<?php

namespace App\Services;

use App\Exceptions\DocumentConversionException;
use App\Models\Resolucion;

class ResolutionPdfService
{
    public function __construct(
        private readonly DocumentConversionService $converter,
        private readonly PdfLetterheadService $letterhead
    ) {}

    public function printCopy(Resolucion $resolution): string
    {
        if ($resolution->pdf_data !== null) {
            $pdf = base64_decode($resolution->pdf_data, true);

            if ($pdf === false || $pdf === '') {
                throw new DocumentConversionException('El PDF almacenado de la resolución no es válido.');
            }
        } else {
            $binary = base64_decode($resolution->documento_data ?? '', true);

            if ($binary === false || $binary === '') {
                throw new DocumentConversionException('El contenido almacenado del documento no es válido.');
            }

            $pdf = $this->converter->convertToPdfStrict(
                $binary,
                $resolution->nombre_archivo,
                $resolution->tipo_archivo
            );

            Resolucion::whereKey($resolution->id)->whereNull('pdf_data')->toBase()->update([
                'pdf_data' => base64_encode($pdf),
            ]);
        }

        return $this->letterhead->apply($pdf);
    }
}
