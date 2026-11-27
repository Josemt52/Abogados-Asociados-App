<?php

namespace App\Services;

use App\Models\Resolucion;
use App\Models\ResolucionImagen;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\Storage;
use InvalidArgumentException;
use RuntimeException;

class ResolutionPageImages
{
    /**
     * @param  list<string>  $ids
     * @return Collection<string, ResolucionImagen>
     */
    public function forResolution(int $resolutionId, array $ids): Collection
    {
        $ids = array_unique($ids);
        $images = ResolucionImagen::where('resolucion_id', $resolutionId)->whereKey($ids)->get()->keyBy('id');
        if ($images->count() !== count($ids)) {
            throw new InvalidArgumentException('Una página importada no pertenece a esta resolución.');
        }

        return $images;
    }

    public function pruneUnused(): int
    {
        $removed = 0;
        // Pending drafts can remain open indefinitely. Only completed documents are immutable.
        ResolucionImagen::query()->with('resolucion:id,contenido_editor')
            ->where(function (Builder $query): void {
                $query->whereNull('resolucion_id')->orWhereHas('resolucion',
                    fn (Builder $resolution) => $resolution->where('estado', Resolucion::ESTADO_COMPLETADA));
            })
            ->chunkById(100, function (Collection $images) use (&$removed): void {
                $referenced = [];
                foreach ($images as $image) {
                    $resolutionId = $image->resolucion_id;
                    $referenced[$resolutionId] ??= $this->referencedIds($image->resolucion?->contenido_editor ?? []);
                    if (isset($referenced[$resolutionId][$image->id])) {
                        continue;
                    }

                    if (! Storage::disk($image->disk)->delete($image->path)) {
                        throw new RuntimeException('No se pudo limpiar la imagen de resolución '.$image->id);
                    }
                    $image->delete();
                    $removed++;
                }
            });

        return $removed;
    }

    /** @return array<string, true> */
    public function referencedIds(array $node): array
    {
        $ids = [];
        if (($node['type'] ?? null) === 'documentPage' && isset($node['attrs']['assetId'])) {
            $ids[$node['attrs']['assetId']] = true;
        }
        foreach ($node['content'] ?? [] as $child) {
            $ids += $this->referencedIds($child);
        }

        return $ids;
    }
}
