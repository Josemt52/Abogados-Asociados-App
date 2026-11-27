<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DocumentConversionException;
use App\Http\Controllers\Controller;
use App\Models\Expediente;
use App\Models\Resolucion;
use App\Models\ResolucionImagen;
use App\Services\DocumentConversionService;
use App\Services\WordFirstPageExtractor;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use RuntimeException;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;

class ResolucionImagenController extends Controller
{
    public function convertir(
        Request $request,
        string $id,
        string $resolucionId,
        WordFirstPageExtractor $validator,
        DocumentConversionService $converter
    ): Response {
        $this->pendingResolution($id, $resolucionId);
        $request->validate(['file' => ['required', 'file', 'extensions:doc,docx', 'max:10240']]);
        $file = $request->file('file');
        $name = $file->getClientOriginalName();
        $binary = $file->get();

        try {
            $validator->assertValid($binary, strtolower($file->getClientOriginalExtension()));
            $pdf = $converter->convertToPdfStrict($binary, $name);
        } catch (InvalidArgumentException|DocumentConversionException $exception) {
            throw ValidationException::withMessages(['file' => $exception->getMessage()]);
        }

        return response($pdf, 200, ['Content-Type' => 'application/pdf', 'Cache-Control' => 'private, no-store']);
    }

    public function store(Request $request, string $id, string $resolucionId): JsonResponse
    {
        $this->pendingResolution($id, $resolucionId);
        $validated = $request->validate([
            'file' => ['required', 'file', 'extensions:png', 'mimes:png', 'max:5120'],
            'sourceDocument' => ['required', 'string', 'max:255', 'not_regex:~[\\\\/[:cntrl:]]~u'],
            'pageNumber' => ['required', 'integer', 'min:1', 'max:2147483647'],
            'importId' => ['required', 'uuid'],
        ]);
        $file = $request->file('file');
        $size = @getimagesize($file->getRealPath());
        if (! $size || $size[2] !== IMAGETYPE_PNG || $size[0] < 1 || $size[1] < 1 || $size[0] * $size[1] > 16000000
            || ! @imagecreatefrompng($file->getRealPath())) {
            throw ValidationException::withMessages(['file' => 'La página debe ser una imagen PNG válida de hasta 16 megapíxeles.']);
        }

        $checksum = hash_file('sha256', $file->getRealPath());
        $diskName = (string) config('filesystems.editor_images_disk', 'local');
        $disk = Storage::disk($diskName);
        $newPath = null;
        try {
            $image = DB::transaction(function () use ($id, $resolucionId, $validated, $checksum, $size, $diskName, $disk, $file, &$newPath) {
                $resolution = $this->pendingResolution($id, $resolucionId, true);
                $pageKey = [
                    'resolucion_id' => $resolution->id,
                    'import_id' => strtolower($validated['importId']),
                    'page_number' => $validated['pageNumber'],
                ];
                $existing = ResolucionImagen::where($pageKey)->first();
                if ($existing) {
                    abort_if($existing->checksum !== $checksum || $existing->source_document !== $validated['sourceDocument'],
                        409, 'La página ya se subió con otro contenido.');

                    return $existing;
                }

                $name = Str::uuid().'.png';
                $directory = 'resoluciones/'.$resolution->id.'/imagenes';
                $newPath = $directory.'/'.$name;
                if (! $disk->putFileAs($directory, $file, $name, ['visibility' => 'private'])) {
                    throw new RuntimeException('No se pudo guardar la página importada.');
                }

                return ResolucionImagen::create($pageKey + [
                    'source_document' => $validated['sourceDocument'],
                    'width' => $size[0],
                    'height' => $size[1],
                    'mime_type' => 'image/png',
                    'disk' => $diskName,
                    'path' => $newPath,
                    'checksum' => $checksum,
                ]);
            });
        } catch (Throwable $exception) {
            if ($newPath !== null) {
                $disk->delete($newPath);
            }
            throw $exception;
        }

        return response()->json([
            'id' => $image->id,
            'url' => $image->url((int) $id),
            'width' => $image->width,
            'height' => $image->height,
            'sourceDocument' => $image->source_document,
            'pageNumber' => $image->page_number,
        ], $image->wasRecentlyCreated ? 201 : 200);
    }

    public function show(string $id, string $resolucionId, string $imagen): StreamedResponse
    {
        $image = ResolucionImagen::where('resolucion_id', $resolucionId)
            ->whereHas('resolucion', fn ($query) => $query->where('expediente_id', $id))
            ->findOrFail($imagen);
        $disk = Storage::disk($image->disk);
        abort_unless($disk->exists($image->path), 404);

        return $disk->response($image->path, $image->id.'.png', [
            'Content-Type' => 'image/png',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    private function pendingResolution(string $id, string $resolucionId, bool $lock = false): Resolucion
    {
        $expediente = Expediente::query()->when($lock, fn ($query) => $query->lockForUpdate())->findOrFail($id);
        $resolution = $expediente->resoluciones()->when($lock, fn ($query) => $query->lockForUpdate())->findOrFail($resolucionId);
        abort_unless($resolution->estado === Resolucion::ESTADO_PENDIENTE && $expediente->ultima_resolucion !== null
            && $resolution->numero === $expediente->ultima_resolucion + 1, 409, 'La resolución no está pendiente o no es la siguiente del expediente.');

        return $resolution;
    }
}
