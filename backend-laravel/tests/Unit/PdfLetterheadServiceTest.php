<?php

namespace Tests\Unit;

use App\Exceptions\DocumentConversionException;
use App\Services\PdfLetterheadService;
use FPDF;
use PHPUnit\Framework\TestCase;
use setasign\Fpdi\PdfParser\PdfParser;
use setasign\Fpdi\PdfParser\StreamReader;
use setasign\Fpdi\PdfReader\PdfReader;

class PdfLetterheadServiceTest extends TestCase
{
    public function test_it_adds_the_letterhead_to_every_page_and_preserves_mixed_paper_sizes(): void
    {
        $source = new FPDF;
        $source->SetAutoPageBreak(false);
        $source->SetFont('Helvetica', '', 12);
        foreach ([['P', 'A4'], ['L', 'Letter'], ['P', [100, 150]]] as [$orientation, $size]) {
            $source->AddPage($orientation, $size);
            $source->Text(1, 5, 'TOP EDGE');
            $source->Text(1, $source->GetPageHeight() - 1, 'BOTTOM EDGE');
        }
        $original = $source->Output('S');

        $result = (new PdfLetterheadService)->apply($original);
        $reader = new PdfReader(new PdfParser(StreamReader::createByString($result)));
        $originalReader = new PdfReader(new PdfParser(StreamReader::createByString($original)));

        $this->assertSame(3, $reader->getPageCount());
        for ($number = 1; $number <= 3; $number++) {
            $page = $reader->getPage($number);
            $this->assertSame($originalReader->getPage($number)->getWidthAndHeight(), $page->getWidthAndHeight());
            $this->assertStringContainsString('(Abogados&asociados)', $page->getContentStream());
            $this->assertStringContainsString('(Dr. J. Antonio Arias Carrasco)', $page->getContentStream());

            // The imported page must fit entirely below the letterhead and
            // inside the paper, including content at its top and bottom edges.
            preg_match('/([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm \/[^ ]+ Do Q/', $page->getContentStream(), $matrix);
            $this->assertCount(5, $matrix);
            [$width, $height] = $page->getWidthAndHeight();
            $this->assertGreaterThan(0, (float) $matrix[1]);
            $this->assertLessThan(1, (float) $matrix[1]);
            $this->assertSame($matrix[1], $matrix[2]);
            $this->assertGreaterThanOrEqual(0, (float) $matrix[3]);
            $this->assertGreaterThanOrEqual(0, (float) $matrix[4]);
            $this->assertLessThanOrEqual($width + 0.1, $width * (float) $matrix[1] + (float) $matrix[3]);
            $pointsPerMm = 72 / 25.4;
            $headerScale = min(1, $width / (180 * $pointsPerMm), $height / (120 * $pointsPerMm));
            $this->assertLessThanOrEqual($height - 28 * $pointsPerMm * $headerScale + 0.1, $height * (float) $matrix[2] + (float) $matrix[4]);
        }
    }

    public function test_it_rejects_invalid_pdf_content(): void
    {
        $this->expectException(DocumentConversionException::class);

        (new PdfLetterheadService)->apply('%PDF-1.4 invalid');
    }
}
