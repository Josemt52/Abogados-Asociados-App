<?php

namespace App\Services;

use App\Exceptions\DocumentConversionException;
use setasign\Fpdi\Fpdi;
use setasign\Fpdi\PdfParser\StreamReader;
use Throwable;

class PdfLetterheadService
{
    /**
     * Create a print copy without changing the stored original or consolidated PDF.
     */
    public function apply(string $document): string
    {
        try {
            if (! str_starts_with($document, '%PDF-')) {
                throw new DocumentConversionException('El documento no es un PDF válido.');
            }

            $pdf = new Fpdi;
            $pdf->SetAutoPageBreak(false);
            $pdf->SetMargins(0, 0, 0);
            $pdf->SetTitle('Documento para impresión', true);
            $pdf->SetAuthor('Abogados&asociados');
            $pageCount = $pdf->setSourceFile(StreamReader::createByString($document));

            if ($pageCount < 1) {
                throw new DocumentConversionException('El documento PDF no contiene páginas.');
            }

            for ($page = 1; $page <= $pageCount; $page++) {
                $template = $pdf->importPage($page);
                $size = $pdf->getTemplateSize($template);
                $pdf->AddPage($size['orientation'], [$size['width'], $size['height']]);

                // Reserve a separate band for the letterhead. Fit the entire
                // original page below it, keeping its proportions and paper size.
                $headerScale = min(1, $size['width'] / 180, $size['height'] / 120);
                $contentTop = 28 * $headerScale;
                $contentHeight = $size['height'] - $contentTop - 4 * $headerScale;
                $contentWidth = $size['width'] * ($contentHeight / $size['height']);
                $pdf->useTemplate(
                    $template,
                    ($size['width'] - $contentWidth) / 2,
                    $contentTop,
                    $contentWidth,
                    $contentHeight
                );

                $this->drawHeader($pdf, $size['width'], $headerScale);
            }

            return $pdf->Output('S');
        } catch (DocumentConversionException $exception) {
            throw $exception;
        } catch (Throwable $exception) {
            throw new DocumentConversionException(
                'No se pudo preparar la cabecera del documento para imprimir.',
                0,
                $exception
            );
        }
    }

    private function drawHeader(Fpdi $pdf, float $width, float $scale): void
    {
        $margin = 14 * $scale;
        $pdf->SetDrawColor(54, 79, 99);
        $pdf->SetTextColor(42, 62, 78);
        $pdf->SetLineWidth(0.4 * $scale);
        $this->drawScales($pdf, $margin, 6 * $scale, $scale);

        $textLeft = $margin + 23 * $scale;
        $pdf->SetFont('Times', 'B', 16 * $scale);
        $pdf->Text($textLeft, 12 * $scale, 'Abogados&asociados');
        $pdf->SetFont('Times', '', 12 * $scale);
        $pdf->Text($textLeft, 18.5 * $scale, 'Dr. J. Antonio Arias Carrasco');
        $pdf->SetLineWidth(0.25 * $scale);
        $pdf->Line($margin, 24 * $scale, $width - $margin, 24 * $scale);
    }

    private function drawScales(Fpdi $pdf, float $x, float $y, float $scale): void
    {
        // Vector strokes stay sharp in print and require no external fonts or images.
        $lines = [
            [8, 0, 8, 14],
            [7, 1, 8, 0], [8, 0, 9, 1],
            [1, 3, 15, 3],
            [3, 3, 0, 9], [3, 3, 6, 9],
            [0, 9, 6, 9],
            [0, 9, 1, 10.3], [1, 10.3, 3, 11],
            [3, 11, 5, 10.3], [5, 10.3, 6, 9],
            [13, 3, 10, 9], [13, 3, 16, 9],
            [10, 9, 16, 9],
            [10, 9, 11, 10.3], [11, 10.3, 13, 11],
            [13, 11, 15, 10.3], [15, 10.3, 16, 9],
            [5, 14, 11, 14], [4, 15, 12, 15],
        ];

        foreach ($lines as [$x1, $y1, $x2, $y2]) {
            $pdf->Line($x + $x1 * $scale, $y + $y1 * $scale, $x + $x2 * $scale, $y + $y2 * $scale);
        }
    }
}
