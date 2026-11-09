<?php

namespace Tests\Feature;

use App\Models\Archivo;
use App\Models\CargaMasiva;
use App\Models\CargaMasivaItem;
use App\Models\Expediente;
use App\Models\Role;
use App\Models\User;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use PHPOpenSourceSaver\JWTAuth\Facades\JWTAuth;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;
use Tests\TestCase;

#[RequiresPhpExtension('pdo_sqlite')]
class AdminDocumentDeletionTest extends TestCase
{
    use RefreshDatabase;

    public static function reviewStatuses(): array
    {
        return [['pendiente'], ['revision'], ['error']];
    }

    #[DataProvider('reviewStatuses')]
    public function test_admin_can_delete_unregistered_review_documents_and_their_files(string $status): void
    {
        [$user, $token] = $this->userWithRole('ADMIN');
        [$batch, $item] = $this->document($user, $status);

        $this->withToken($token)->deleteJson($this->url($item))->assertOk();

        $this->assertDatabaseMissing('carga_masiva_items', ['id' => $item->id]);
        Storage::disk('local')->assertMissing($item->ruta_almacenamiento);
        $batch->refresh();
        $this->assertSame(0, $batch->total_archivos);
        $this->assertSame(0, $batch->procesados);
        $this->assertSame(0, $batch->pendientes + $batch->en_revision + $batch->fallidos);
        $this->assertSame('completado', $batch->estado);
        $this->assertSame(100, $batch->progresoParaUsuario()['progreso']);
        $this->withToken($token)->deleteJson($this->url($item))->assertNotFound();
    }

    public function test_guests_and_regular_users_cannot_delete_documents(): void
    {
        [$user, $token] = $this->userWithRole('USUARIO');
        [, $item] = $this->document($user);

        $this->deleteJson($this->url($item))->assertUnauthorized();
        $this->withToken($token)->deleteJson($this->url($item))->assertForbidden();

        $this->assertDatabaseHas('carga_masiva_items', ['id' => $item->id]);
        Storage::disk('local')->assertExists($item->ruta_almacenamiento);
    }

    public static function protectedStatuses(): array
    {
        return [['registrado'], ['en_cola'], ['procesando'], ['esperando_archivo']];
    }

    #[DataProvider('protectedStatuses')]
    public function test_active_or_registered_documents_cannot_be_deleted(string $status): void
    {
        [$user, $token] = $this->userWithRole('ADMIN');
        [$batch, $item] = $this->document($user, $status);

        $this->withToken($token)->deleteJson($this->url($item))->assertStatus(409);

        $this->assertDatabaseHas('carga_masiva_items', ['id' => $item->id]);
        $this->assertSame(1, $batch->fresh()->total_archivos);
        Storage::disk('local')->assertExists($item->ruta_almacenamiento);
    }

    public function test_discarding_duplicate_documents_preserves_the_case_and_other_reviews(): void
    {
        [$user, $token] = $this->userWithRole('ADMIN');
        [$batch, $item] = $this->document($user, 'revision');
        $case = Expediente::create(['numero' => '001-2026', 'requiere_revision' => true]);
        $file = Archivo::create([
            'expediente_id' => $case->id,
            'es_principal' => true,
            'nombre_archivo' => 'registrado.docx',
            'tipo_archivo' => 'application/octet-stream',
            'documento_data' => base64_encode('documento registrado'),
        ]);
        $item->update(['expediente_id' => $case->id, 'motivo_revision' => 'numero_duplicado', 'es_duplicado' => true]);
        $other = $item->replicate();
        $other->ruta_almacenamiento = 'cargas-masivas/test/otro.docx';
        $other->save();
        Storage::disk('local')->put($other->ruta_almacenamiento, 'otro documento');
        $batch->update(['total_archivos' => 2]);
        $batch->actualizarContadores();

        $this->withToken($token)->deleteJson($this->url($item))->assertOk();
        $this->assertTrue($case->fresh()->requiere_revision);
        $this->assertSame(1, $batch->fresh()->en_revision);
        Storage::disk('local')->assertExists($other->ruta_almacenamiento);

        $this->withToken($token)->deleteJson($this->url($other))->assertOk();
        $this->assertFalse($case->fresh()->requiere_revision);
        $this->assertSame(base64_encode('documento registrado'), $file->fresh()->documento_data);
        $this->assertDatabaseHas('expedientes', ['id' => $case->id]);
        $this->assertDatabaseHas('archivos', ['id' => $file->id]);
    }

    public function test_review_with_an_existing_registered_file_cannot_be_deleted(): void
    {
        [$user, $token] = $this->userWithRole('ADMIN');
        [, $item] = $this->document($user);
        $case = Expediente::create(['numero' => '001-2026']);
        $file = Archivo::create([
            'expediente_id' => $case->id,
            'nombre_archivo' => 'registrado.docx',
            'tipo_archivo' => 'application/octet-stream',
            'documento_data' => base64_encode('documento registrado'),
        ]);
        $item->update(['archivo_id' => $file->id, 'expediente_id' => $case->id]);

        $this->withToken($token)->deleteJson($this->url($item))->assertStatus(409);

        $this->assertDatabaseHas('carga_masiva_items', ['id' => $item->id]);
        $this->assertDatabaseHas('archivos', ['id' => $file->id]);
    }

    public function test_deleting_a_review_does_not_complete_a_batch_still_processing(): void
    {
        [$user, $token] = $this->userWithRole('ADMIN');
        [$batch, $item] = $this->document($user);
        $other = $item->replicate();
        $other->estado = CargaMasivaItem::ESTADO_EN_COLA;
        $other->ruta_almacenamiento = 'cargas-masivas/test/otro.docx';
        $other->save();
        $batch->update(['total_archivos' => 2]);
        $batch->actualizarContadores();

        $this->withToken($token)->deleteJson($this->url($item))->assertOk();

        $batch->refresh();
        $this->assertSame(1, $batch->total_archivos);
        $this->assertSame(1, $batch->archivos_recibidos);
        $this->assertSame(0, $batch->procesados);
        $this->assertSame('procesando', $batch->estado);
        $this->assertNull($batch->completado_at);
    }

    public function test_missing_original_file_does_not_prevent_removing_the_review(): void
    {
        [$user, $token] = $this->userWithRole('ADMIN');
        [, $item] = $this->document($user);
        Storage::disk('local')->delete($item->ruta_almacenamiento);

        $this->withToken($token)->deleteJson($this->url($item))->assertOk();

        $this->assertDatabaseMissing('carga_masiva_items', ['id' => $item->id]);
    }

    public function test_storage_failure_preserves_the_review_and_batch_counters(): void
    {
        [$user, $token] = $this->userWithRole('ADMIN');
        [$batch, $item] = $this->document($user);
        $disk = \Mockery::mock(FilesystemAdapter::class);
        $disk->shouldReceive('exists')->with($item->ruta_almacenamiento)->once()->andReturnTrue();
        $disk->shouldReceive('delete')->with($item->ruta_almacenamiento)->once()->andReturnFalse();
        Storage::shouldReceive('disk')->with('local')->andReturn($disk);

        $this->withToken($token)->deleteJson($this->url($item))->assertStatus(500);

        $this->assertDatabaseHas('carga_masiva_items', ['id' => $item->id]);
        $this->assertSame(1, $batch->fresh()->total_archivos);
        $this->assertSame(1, $batch->fresh()->pendientes);
    }

    private function userWithRole(string $name): array
    {
        $role = Role::create(['nombre' => $name]);
        $user = User::create(['nombre' => 'Operador', 'username' => 'operador', 'password' => 'secret123', 'rol_id' => $role->id]);

        return [$user, JWTAuth::fromUser($user)];
    }

    private function document(User $user, string $status = 'pendiente'): array
    {
        Storage::fake('local');
        $batch = CargaMasiva::create([
            'user_id' => $user->id,
            'total_archivos' => 1,
            'registro_automatico' => true,
            'confianza_minima' => 0.65,
        ]);
        $item = $batch->items()->create([
            'nombre_original' => 'sin-datos.docx',
            'extension' => 'docx',
            'tamano_bytes' => 9,
            'ruta_almacenamiento' => 'cargas-masivas/test/sin-datos.docx',
            'estado' => $status,
            'progreso' => 100,
        ]);
        Storage::disk('local')->put($item->ruta_almacenamiento, 'documento');
        $batch->actualizarContadores();

        return [$batch, $item];
    }

    private function url(CargaMasivaItem $item): string
    {
        return "/api/admin/cargas-masivas/items/{$item->id}";
    }
}
