<?php

namespace Tests\Feature;

use App\Exceptions\DocumentConversionException;
use App\Models\Expediente;
use App\Models\Resolucion;
use App\Models\ResolucionImagen;
use App\Models\Role;
use App\Models\User;
use App\Services\LibreOfficeService;
use App\Services\ResolutionPageImages;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use InvalidArgumentException;
use PhpOffice\PhpWord\IOFactory;
use PhpOffice\PhpWord\PhpWord;
use PHPOpenSourceSaver\JWTAuth\Facades\JWTAuth;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;
use Tests\TestCase;

#[RequiresPhpExtension('pdo_sqlite')]
class ResolutionPageImportTest extends TestCase
{
    use RefreshDatabase;

    private Resolucion $resolution;

    private string $base;

    private string $diskName;

    protected function setUp(): void
    {
        parent::setUp();
        $this->diskName = 'resolution-images-test-'.getmypid();
        config()->set('filesystems.editor_images_disk', $this->diskName);
        config()->set('filesystems.disks.'.$this->diskName.'.driver', 'local');
        Storage::fake($this->diskName);
        $this->resolution = $this->newResolution();
        $this->base = '/api/expedientes/'.$this->resolution->expediente_id.'/resoluciones/'.$this->resolution->id;
    }

    public function test_page_is_private_scoped_and_uploaded_once_per_import(): void
    {
        $this->postJson($this->base.'/imagenes')->assertUnauthorized();
        $this->login();
        $page = $this->page();
        $response = $this->post($this->base.'/imagenes', $page)->assertCreated()
            ->assertJsonPath('sourceDocument', 'Anexo.pdf')->assertJsonPath('pageNumber', 5)
            ->assertJsonPath('width', 100)->assertJsonPath('height', 140);
        $image = ResolucionImagen::findOrFail($response->json('id'));
        $url = $response->json('url');
        $this->assertSame($this->base.'/imagenes/'.$image->id, $url);
        $this->assertFileExists($image->localPath());
        $this->assertSame($image->binary(), $this->get($url)->assertOk()->assertHeader('Content-Type', 'image/png')->streamedContent());

        $this->post($this->base.'/imagenes', $page)->assertOk()->assertJsonPath('id', $image->id);
        $this->post($this->base.'/imagenes', ['sourceDocument' => 'Otro.pdf'] + $page)->assertConflict();
        $this->assertCount(1, Storage::disk($this->diskName)->allFiles());
        $this->assertDatabaseCount('resolucion_imagenes', 1);
        $other = $this->newResolution();
        $this->getJson('/api/expedientes/'.$other->expediente_id.'/resoluciones/'.$this->resolution->id.'/imagenes/'.$image->id)->assertNotFound();
        $this->getJson('/api/expedientes/'.$other->expediente_id.'/resoluciones/'.$other->id.'/imagenes/'.$image->id)->assertNotFound();
        $this->expectException(InvalidArgumentException::class);
        app(ResolutionPageImages::class)->forResolution($other->id, [$image->id]);
    }

    public function test_image_validation_and_closed_resolution_reject_uploads(): void
    {
        $this->login();
        $page = $this->page();
        $this->post($this->base.'/imagenes', ['file' => UploadedFile::fake()->createWithContent('anexo.png', 'texto')] + $page)
            ->assertUnprocessable()->assertJsonValidationErrors('file');
        $this->post($this->base.'/imagenes', ['file' => UploadedFile::fake()->create('anexo.png', 5121, 'image/png')] + $page)
            ->assertUnprocessable()->assertJsonValidationErrors('file');
        $this->post($this->base.'/imagenes', ['pageNumber' => 0, 'sourceDocument' => 'ruta/anexo.pdf'] + $page)
            ->assertUnprocessable()->assertJsonValidationErrors(['pageNumber', 'sourceDocument']);
        $this->resolution->update(['estado' => Resolucion::ESTADO_COMPLETADA]);
        $this->post($this->base.'/imagenes', $page)->assertConflict();
        $this->assertDatabaseCount('resolucion_imagenes', 0);
    }

    public function test_page_uploads_do_not_consume_the_word_conversion_limit(): void
    {
        $this->login();
        $page = $this->page();

        for ($pageNumber = 1; $pageNumber <= 11; $pageNumber++) {
            $this->post($this->base.'/imagenes', ['pageNumber' => $pageNumber] + $page)->assertCreated();
        }

        $this->post($this->base.'/importaciones/convertir', [
            'file' => UploadedFile::fake()->createWithContent('A.docx', 'x'),
        ])->assertUnprocessable()->assertJsonValidationErrors('file');
    }

    public function test_word_conversion_is_throttled_after_ten_requests(): void
    {
        $this->login();
        $payload = ['file' => UploadedFile::fake()->createWithContent('A.docx', 'x')];

        for ($attempt = 1; $attempt <= 10; $attempt++) {
            $this->post($this->base.'/importaciones/convertir', $payload)->assertUnprocessable();
        }

        $this->post($this->base.'/importaciones/convertir', $payload)->assertTooManyRequests();
    }

    public function test_word_conversion_uses_full_document_without_modifying_the_draft(): void
    {
        $this->login();
        $pdf = Pdf::loadHTML('<p>Prueba</p>')->output();
        $word = new PhpWord;
        $word->addSection()->addText('Documento con cabecera.');
        $temp = tempnam(sys_get_temp_dir(), 'import_word_');
        try {
            IOFactory::createWriter($word, 'Word2007')->save($temp);
            $docx = file_get_contents($temp);
        } finally {
            unlink($temp);
        }
        $doc = hex2bin('d0cf11e0a1b11ae1').'DOC';
        $converter = $this->mock(LibreOfficeService::class);
        $converter->shouldReceive('convertToPdf')->once()->with($docx, 'docx')->andReturn($pdf);
        $converter->shouldReceive('convertToPdf')->once()->with($doc, 'doc')->andReturn($pdf);
        foreach (['docx' => $docx, 'doc' => $doc] as $extension => $bytes) {
            $response = $this->post($this->base.'/importaciones/convertir', [
                'file' => UploadedFile::fake()->createWithContent('Anexo.'.$extension, $bytes),
            ])->assertOk()->assertHeader('Content-Type', 'application/pdf');
            $this->assertSame($pdf, $response->getContent());
        }
        $this->assertNull($this->resolution->fresh()->contenido_editor);
        $this->assertDatabaseCount('archivos', 0);
        $this->assertDatabaseCount('resolucion_imagenes', 0);
    }

    public function test_corrupt_word_or_unavailable_converter_returns_validation_error(): void
    {
        $this->login();
        $this->post($this->base.'/importaciones/convertir', [
            'file' => UploadedFile::fake()->createWithContent('inválido.docx', 'sin contenido Word'),
        ])->assertUnprocessable()->assertJsonValidationErrors('file');
        $this->mock(LibreOfficeService::class)->shouldReceive('convertToPdf')->once()
            ->andThrow(new DocumentConversionException('LibreOffice no está disponible.'));
        $this->post($this->base.'/importaciones/convertir', [
            'file' => UploadedFile::fake()->createWithContent('Anexo.doc', hex2bin('d0cf11e0a1b11ae1').'DOC'),
        ])->assertUnprocessable()->assertJsonPath('errors.file.0', 'LibreOffice no está disponible.');
    }

    public function test_cleanup_preserves_pending_and_referenced_pages_and_removes_deleted_expediente_files(): void
    {
        $this->login();
        $keep = $this->post($this->base.'/imagenes', $this->page())->assertCreated()->json('id');
        $remove = $this->post($this->base.'/imagenes', $this->page())->assertCreated()->json('id');
        $images = app(ResolutionPageImages::class);
        $this->assertSame(0, $images->pruneUnused());
        $this->resolution->update([
            'estado' => Resolucion::ESTADO_COMPLETADA,
            'contenido_editor' => ['type' => 'doc', 'content' => [['type' => 'documentPage', 'attrs' => ['assetId' => $keep]]]],
        ]);
        $this->assertSame(1, $images->pruneUnused());
        $this->assertDatabaseMissing('resolucion_imagenes', ['id' => $remove]);
        $this->assertDatabaseHas('resolucion_imagenes', ['id' => $keep]);
        $this->resolution->expediente->delete();
        $this->artisan('resoluciones:limpiar-imagenes')->assertSuccessful();
        $this->assertDatabaseCount('resolucion_imagenes', 0);
        $this->assertCount(0, Storage::disk($this->diskName)->allFiles());
    }

    private function page(): array
    {
        return [
            'file' => UploadedFile::fake()->image('anexo.png', 100, 140),
            'sourceDocument' => 'Anexo.pdf',
            'importId' => (string) Str::uuid(),
            'pageNumber' => 5,
        ];
    }

    private function login(): void
    {
        $role = Role::create(['nombre' => 'USUARIO']);
        $user = User::create(['nombre' => 'Importador', 'username' => 'usuario', 'password' => 'secret123', 'rol_id' => $role->id]);
        $this->withToken(JWTAuth::fromUser($user))->withHeader('Accept', 'application/json');
    }

    private function newResolution(): Resolucion
    {
        $expediente = Expediente::create(['numero' => 'EXP-'.Str::uuid(), 'ultima_resolucion' => 0, 'archivo' => false]);

        return $expediente->resoluciones()->create(['numero' => 1, 'estado' => Resolucion::ESTADO_PENDIENTE]);
    }
}
