<?php

use App\Services\ResolutionPageImages;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote')->hourly();

Artisan::command('resoluciones:limpiar-imagenes', function (ResolutionPageImages $images) {
    $this->info('Páginas eliminadas: '.$images->pruneUnused());
})->purpose('Eliminar páginas descartadas de resoluciones cerradas o eliminadas')->daily();
