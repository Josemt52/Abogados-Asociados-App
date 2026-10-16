<?php

namespace Tests\Feature;

use App\Models\Archivo;
use App\Models\Expediente;
use App\Services\LibreOfficeService;
use Barryvdh\DomPDF\Facade\Pdf;
use FPDF;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Mockery\MockInterface;
use PhpOffice\PhpWord\IOFactory;
use PhpOffice\PhpWord\PhpWord;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;
use setasign\Fpdi\PdfParser\PdfParser;
use setasign\Fpdi\PdfParser\StreamReader;
use setasign\Fpdi\PdfReader\PdfReader;
use Tests\TestCase;

#[RequiresPhpExtension('pdo_sqlite')]
class DocumentPreviewTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware();
    }

    public function test_preview_uses_the_file_extension_and_returns_a_verified_pdf(): void
    {
        $expediente = $this->expedienteWithDocument(
            'Resolución 20.PDF',
            'application/octet-stream',
            Pdf::loadHTML('<p>Resolución veinte</p>')->output()
        );

        $response = $this->get('/api/expedientes/'.$expediente->id.'/pdf');

        $response
            ->assertOk()
            ->assertHeader('Content-Type', 'application/pdf')
            ->assertHeader('Content-Disposition', 'inline; filename="Resolucion_20.pdf"')
            ->assertHeader('X-Content-Type-Options', 'nosniff');

        $this->assertStringStartsWith('%PDF-', $response->getContent());
    }

    public function test_preview_returns_415_instead_of_returning_an_unsupported_binary(): void
    {
        $expediente = $this->expedienteWithDocument(
            'expediente.txt',
            'application/pdf',
            Pdf::loadHTML('<p>Documento con extensión incorrecta</p>')->output()
        );

        $this->getJson('/api/expedientes/'.$expediente->id.'/pdf')
            ->assertStatus(415)
            ->assertJsonPath('error', 'Formato de documento no compatible');
    }

    public function test_print_copy_has_a_letterhead_on_every_page_and_leaves_the_original_unchanged(): void
    {
        $pdf = new FPDF;
        $pdf->SetFont('Helvetica', '', 12);
        $pdf->AddPage();
        $pdf->Text(20, 20, 'Original page one');
        $pdf->AddPage('L');
        $pdf->Text(20, 20, 'Original page two');
        $original = $pdf->Output('S');
        $expediente = $this->expedienteWithDocument('expediente.pdf', 'application/pdf', $original);

        $response = $this->get('/api/expedientes/'.$expediente->id.'/pdf')->assertOk();
        $reader = new PdfReader(new PdfParser(StreamReader::createByString($response->getContent())));
        $this->assertSame(2, $reader->getPageCount());
        foreach ([1, 2] as $page) {
            $this->assertStringContainsString('(Abogados&asociados)', $reader->getPage($page)->getContentStream());
            $this->assertStringContainsString('(Dr. J. Antonio Arias Carrasco)', $reader->getPage($page)->getContentStream());
        }
        $response->assertHeader('Content-Length', (string) strlen($response->getContent()));
        $this->assertSame(base64_encode($original), $expediente->archivoData->fresh()->documento_data);
        $download = $this->get('/api/expedientes/'.$expediente->id.'/archivo/download')->assertOk();
        $this->assertSame($original, $download->streamedContent());
        $secondResponse = $this->get('/api/expedientes/'.$expediente->id.'/pdf')->assertOk();
        $secondReader = new PdfReader(new PdfParser(StreamReader::createByString($secondResponse->getContent())));
        foreach ([1, 2] as $page) {
            $this->assertSame(1, substr_count($secondReader->getPage($page)->getContentStream(), '(Abogados&asociados)'));
        }
    }

    public function test_preview_returns_422_when_the_stored_pdf_is_invalid(): void
    {
        $expediente = $this->expedienteWithDocument(
            'expediente.pdf',
            'application/pdf',
            'contenido corrupto'
        );

        $this->getJson('/api/expedientes/'.$expediente->id.'/pdf')
            ->assertUnprocessable()
            ->assertJsonPath('error', 'No se pudo procesar el documento');
    }

    public function test_word_previews_also_include_the_letterhead_after_conversion(): void
    {
        $this->mock(LibreOfficeService::class, function (MockInterface $mock): void {
            $mock->shouldReceive('isAvailable')->once()->andReturnFalse();
        });
        $path = tempnam(sys_get_temp_dir(), 'letterhead_word_');
        $word = new PhpWord;
        $word->addSection()->addText('Resolucion creada en Word');

        try {
            IOFactory::createWriter($word, 'Word2007')->save($path);
            $expediente = $this->expedienteWithDocument(
                'expediente.docx',
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                file_get_contents($path)
            );

            $response = $this->get('/api/expedientes/'.$expediente->id.'/pdf')
                ->assertOk()
                ->assertHeader('Content-Type', 'application/pdf');
            $reader = new PdfReader(new PdfParser(StreamReader::createByString($response->getContent())));
            $this->assertSame(1, $reader->getPageCount());
            $this->assertStringContainsString('(Abogados&asociados)', $reader->getPage(1)->getContentStream());
            $this->assertStringContainsString('(Dr. J. Antonio Arias Carrasco)', $reader->getPage(1)->getContentStream());
        } finally {
            @unlink($path);
        }
    }

    public function test_original_download_normalizes_pdf_headers_and_rejects_invalid_storage(): void
    {
        $expediente = $this->expedienteWithDocument(
            'Resolución 20.PDF',
            'application/octet-stream',
            Pdf::loadHTML('<p>Resolución veinte</p>')->output()
        );

        $this->get('/api/expedientes/'.$expediente->id.'/archivo/download')
            ->assertOk()
            ->assertHeader('Content-Type', 'application/pdf')
            ->assertHeader('X-Content-Type-Options', 'nosniff');

        Archivo::where('expediente_id', $expediente->id)->update([
            'documento_data' => 'base64-invalido',
        ]);

        $this->getJson('/api/expedientes/'.$expediente->id.'/archivo/download')
            ->assertUnprocessable()
            ->assertJsonPath('message', 'El documento almacenado no es válido.');
    }

    private function expedienteWithDocument(string $fileName, string $mimeType, string $content): Expediente
    {
        $expediente = Expediente::create([
            'numero' => 'EXP-'.fake()->unique()->numerify('####'),
            'archivo' => true,
            'nombre_archivo' => $fileName,
        ]);

        Archivo::create([
            'expediente_id' => $expediente->id,
            'nombre_archivo' => $fileName,
            'tipo_archivo' => $mimeType,
            'documento_data' => base64_encode($content),
        ]);

        return $expediente;
    }
}
