<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

class ResolucionImagen extends Model
{
    use HasUuids;

    protected $table = 'resolucion_imagenes';

    protected $fillable = [
        'resolucion_id', 'import_id', 'page_number', 'source_document',
        'width', 'height', 'disk', 'path', 'mime_type', 'checksum',
    ];

    protected $casts = ['resolucion_id' => 'integer', 'page_number' => 'integer', 'width' => 'integer', 'height' => 'integer'];

    public function resolucion(): BelongsTo
    {
        return $this->belongsTo(Resolucion::class);
    }

    public function url(int $expedienteId): string
    {
        return route('resoluciones.imagenes.show', [$expedienteId, $this->resolucion_id, $this->id], false);
    }

    public function binary(): string
    {
        $data = Storage::disk($this->disk)->get($this->path);
        if ($data === null || $data === '') {
            throw new RuntimeException('No se pudo leer una imagen de la resolución.');
        }

        return $data;
    }

    public function localPath(): ?string
    {
        if (config('filesystems.disks.'.$this->disk.'.driver') !== 'local') {
            return null;
        }

        $path = Storage::disk($this->disk)->path($this->path);
        if (! is_file($path) || ! is_readable($path)) {
            throw new RuntimeException('No se pudo leer una imagen de la resolución.');
        }

        return $path;
    }
}
