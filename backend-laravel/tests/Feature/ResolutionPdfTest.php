<?php

namespace Tests\Feature;

use App\Exceptions\DocumentConversionException;
use App\Models\Expediente;
use App\Models\Resolucion;
use App\Models\Role;
use App\Models\User;
use App\Services\LibreOfficeService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Mockery\MockInterface;
use PHPOpenSourceSaver\JWTAuth\Facades\JWTAuth;
use PhpOffice\PhpWord\IOFactory;
use PhpOffice\PhpWord\PhpWord;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;
use setasign\Fpdi\Fpdi;
use setasign\Fpdi\PdfParser\StreamReader;
use Tests\TestCase;

#[RequiresPhpExtension('pdo_sqlite')]
class ResolutionPdfTest extends TestCase
{
    use RefreshDatabase;

    public function test_latest_pdf_uses_the_highest_completed_resolution_and_keeps_pdf_data_private(): void
    {
        $this->authenticate();
        $expediente = Expediente::create(['numero' => 'EXP-PDF-1']);
        $url = "/api/expedientes/{$expediente->id}/resoluciones";

        $latest = $expediente->resoluciones()->create([
            'numero' => 5,
            'estado' => Resolucion::ESTADO_COMPLETADA,
            'pdf_data' => base64_encode($this->pdf(2)),
        ]);
        $expediente->resoluciones()->create([
            'numero' => 4,
            'estado' => Resolucion::ESTADO_COMPLETADA,
            'pdf_data' => base64_encode($this->pdf()),
        ]);
        $expediente->resoluciones()->create(['numero' => 6, 'estado' => Resolucion::ESTADO_PENDIENTE]);

        $this->mock(LibreOfficeService::class, function (MockInterface $mock): void {
            $mock->shouldNotReceive('convertToPdf');
        });

        $response = $this->get("{$url}/ultima/pdf")
            ->assertOk()
            ->assertHeader('Content-Type', 'application/pdf')
            ->assertHeader('Content-Disposition', 'inline; filename="resolucion_5.pdf"')
            ->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertTrue($response->headers->hasCacheControlDirective('private'));
        $this->assertTrue($response->headers->hasCacheControlDirective('no-store'));
        $this->assertSame(2, (new Fpdi)->setSourceFile(StreamReader::createByString($response->getContent())));
        $this->assertNotSame(base64_decode($latest->pdf_data, true), $response->getContent());

        $this->getJson($url)->assertOk()->assertJsonCount(3, 'resoluciones')
            ->assertJsonMissingPath('resoluciones.0.pdf_data')
            ->assertJsonMissingPath('resoluciones.1.pdf_data')
            ->assertJsonMissingPath('resoluciones.2.pdf_data');
    }

    public function test_latest_pdf_requires_a_completed_non_base_resolution_but_the_base_can_be_printed(): void
    {
        $this->authenticate();
        $expediente = Expediente::create(['numero' => 'EXP-PDF-2']);
        $url = "/api/expedientes/{$expediente->id}/resoluciones";
        $message = 'El expediente aún no tiene resoluciones completadas.';
        $this->getJson("{$url}/ultima/pdf")->assertNotFound()->assertExactJson(['message' => $message]);

        $pdf = $this->pdf();
        $base = $expediente->resoluciones()->create([
            'numero' => 8,
            'estado' => Resolucion::ESTADO_BASE,
            'es_documento_base' => true,
            'nombre_archivo' => 'base.pdf',
            'tipo_archivo' => 'application/pdf',
            'documento_data' => base64_encode($pdf),
        ]);

        $this->getJson("{$url}/ultima/pdf")->assertNotFound()->assertExactJson(['message' => $message]);
        $this->get("{$url}/{$base->id}/pdf")->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $this->assertSame(base64_encode($pdf), $base->fresh()->pdf_data);
    }

    public function test_resolution_pdf_rejects_pending_missing_and_unrelated_documents(): void
    {
        $this->authenticate();
        $expediente = Expediente::create(['numero' => 'EXP-PDF-3']);
        $other = Expediente::create(['numero' => 'EXP-PDF-4']);
        $url = "/api/expedientes/{$expediente->id}/resoluciones";
        $pending = $expediente->resoluciones()->create(['numero' => 2, 'estado' => Resolucion::ESTADO_PENDIENTE]);
        $missing = $expediente->resoluciones()->create(['numero' => 1, 'estado' => Resolucion::ESTADO_COMPLETADA]);
        $unrelated = $other->resoluciones()->create(['numero' => 1, 'estado' => Resolucion::ESTADO_COMPLETADA]);

        $this->getJson("{$url}/{$pending->id}/pdf")->assertNotFound()
            ->assertJsonPath('message', 'El documento estará disponible cuando la resolución se complete.');
        $this->getJson("{$url}/{$missing->id}/pdf")->assertNotFound()
            ->assertJsonPath('message', 'Esta resolución todavía no tiene un documento asociado.');
        $this->getJson("{$url}/{$unrelated->id}/pdf")->assertNotFound()
            ->assertJsonPath('message', 'No se encontró la resolución en este expediente.');
    }

    public function test_legacy_document_is_converted_once_and_cached_for_both_endpoints(): void
    {
        $this->authenticate();
        $expediente = Expediente::create(['numero' => 'EXP-PDF-5']);
        $url = "/api/expedientes/{$expediente->id}/resoluciones";
        $original = 'Contenido del Word';
        $resolution = $expediente->resoluciones()->create([
            'numero' => 1,
            'estado' => Resolucion::ESTADO_COMPLETADA,
            'nombre_archivo' => 'resolucion.doc',
            'tipo_archivo' => 'application/msword',
            'documento_data' => base64_encode($original),
        ]);
        $pdf = $this->pdf();
        $this->mock(LibreOfficeService::class, function (MockInterface $mock) use ($original, $pdf): void {
            $mock->shouldReceive('convertToPdf')->once()->with($original, 'doc')->andReturn($pdf);
        });

        $this->get("{$url}/ultima/pdf")->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $this->assertSame(base64_encode($pdf), $resolution->fresh()->pdf_data);
        $this->get("{$url}/{$resolution->id}/pdf")->assertOk()->assertHeader('Content-Type', 'application/pdf');
    }

    public function test_conversion_failures_return_a_spanish_message_and_do_not_cache_a_pdf(): void
    {
        $this->authenticate();
        $expediente = Expediente::create(['numero' => 'EXP-PDF-6']);
        $url = "/api/expedientes/{$expediente->id}/resoluciones";
        $resolution = $expediente->resoluciones()->create([
            'numero' => 1,
            'estado' => Resolucion::ESTADO_COMPLETADA,
            'nombre_archivo' => 'resolucion.doc',
            'documento_data' => base64_encode('Word no válido'),
        ]);
        $this->mock(LibreOfficeService::class, function (MockInterface $mock): void {
            $mock->shouldReceive('convertToPdf')->once()
                ->andThrow(new DocumentConversionException('No se pudo convertir el documento.'));
        });

        $this->getJson("{$url}/ultima/pdf")->assertUnprocessable()
            ->assertJsonPath('message', 'No se pudo convertir el documento.');
        $this->assertNull($resolution->fresh()->pdf_data);

        $resolution->update(['nombre_archivo' => 'resolucion.txt']);
        $this->getJson("{$url}/{$resolution->id}/pdf")->assertUnprocessable()
            ->assertJsonPath('message', 'El formato del documento no es compatible. Solo se admiten archivos PDF, DOC y DOCX.');
    }

    public function test_legacy_docx_pdf_is_retried_and_cached_only_after_libreoffice_succeeds(): void
    {
        $this->authenticate();
        $expediente = Expediente::create(['numero' => 'EXP-PDF-7']);
        $url = "/api/expedientes/{$expediente->id}/resoluciones/ultima/pdf";

        $document = new PhpWord;
        $document->addSection()->addText('Contenido de la resolución');
        $path = tempnam(storage_path('framework'), 'legacy_docx_');

        try {
            IOFactory::createWriter($document, 'Word2007')->save($path);
            $original = file_get_contents($path);
        } finally {
            unlink($path);
        }

        $resolution = $expediente->resoluciones()->create([
            'numero' => 1,
            'estado' => Resolucion::ESTADO_COMPLETADA,
            'nombre_archivo' => 'resolucion.docx',
            'tipo_archivo' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'documento_data' => base64_encode($original),
        ]);

        $pdf = $this->pdf();
        $message = 'LibreOffice no pudo convertir el archivo DOCX.';
        $this->mock(LibreOfficeService::class, function (MockInterface $mock) use ($original, $pdf, $message): void {
            $mock->allows('isAvailable')->andReturnTrue();
            $mock->shouldReceive('convertToPdf')->once()->with($original, 'docx')->ordered()
                ->andThrow(new DocumentConversionException($message));
            $mock->shouldReceive('convertToPdf')->once()->with($original, 'docx')->ordered()
                ->andReturn($pdf);
        });

        $this->getJson($url)->assertUnprocessable()
            ->assertHeader('Content-Type', 'application/json')
            ->assertJsonPath('message', $message);
        $this->assertNull($resolution->fresh()->pdf_data);

        $response = $this->get($url)->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $this->assertStringStartsWith('%PDF-', $response->getContent());
        $this->assertSame(base64_encode($pdf), $resolution->fresh()->pdf_data);
    }

    public function test_resolution_pdf_endpoints_require_authentication(): void
    {
        $this->getJson('/api/expedientes/1/resoluciones/ultima/pdf')->assertUnauthorized();
        $this->getJson('/api/expedientes/1/resoluciones/2/pdf')->assertUnauthorized();
    }

    private function authenticate(): void
    {
        $role = Role::create(['nombre' => 'USUARIO']);
        $user = User::create([
            'nombre' => 'Usuario de prueba',
            'username' => 'resolucion-pdf-test',
            'password' => 'secret123',
            'rol_id' => $role->id,
        ]);

        $this->withToken(JWTAuth::fromUser($user));
    }

    private function pdf(int $pages = 1): string
    {
        $pdf = new Fpdi;

        for ($page = 1; $page <= $pages; $page++) {
            $pdf->AddPage();
        }

        return $pdf->Output('S');
    }
}
