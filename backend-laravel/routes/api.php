<?php

use App\Http\Controllers\Api\AdminCargaMasivaController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CargaMasivaController;
use App\Http\Controllers\Api\ContactController;
use App\Http\Controllers\Api\DocumentoController;
use App\Http\Controllers\Api\EstadisticasController;
use App\Http\Controllers\Api\ExpedienteController;
use App\Http\Controllers\Api\ResolucionController;
use App\Http\Controllers\Api\ResolucionImagenController;
use App\Http\Controllers\Api\UsuarioController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| API Routes
|--------------------------------------------------------------------------
*/

// Public routes
Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:5,1,login'); // 5 intentos por minuto
Route::post('/contacto', [ContactController::class, 'store'])->middleware('throttle:10,1,contacto'); // 10 mensajes por minuto

// Protected routes (require JWT)
Route::middleware('auth:api')->group(function () {
    // Auth endpoints
    Route::post('/auth/logout', [AuthController::class, 'logout']);
    Route::post('/auth/refresh', [AuthController::class, 'refresh']);
    Route::get('/auth/me', [AuthController::class, 'me']);

    // Carga masiva de expedientes. El progreso para usuarios no expone
    // motivos, confianza ni errores de revisión.
    Route::post('/cargas-masivas', [CargaMasivaController::class, 'store'])
        ->middleware('throttle:10,1,cargas-masivas');
    Route::post('/cargas-masivas/{carga}/items/{item}/archivo', [CargaMasivaController::class, 'upload'])
        ->middleware('throttle:120,1,cargas-masivas-archivo');
    Route::get('/cargas-masivas/{carga}', [CargaMasivaController::class, 'show'])
        ->middleware('throttle:120,1,cargas-masivas-estado');

    // Expedientes endpoints
    Route::apiResource('expedientes', ExpedienteController::class);
    Route::post('/expedientes/{id}/archivo', [ExpedienteController::class, 'uploadFile']);
    Route::get('/expedientes/{id}/archivo/download', [ExpedienteController::class, 'downloadFile']);

    // Resoluciones endpoints
    Route::get('/expedientes/{id}/resoluciones', [ResolucionController::class, 'index']);
    Route::post('/expedientes/{id}/resoluciones/confirmar-inicial', [ResolucionController::class, 'confirmarInicial']);
    Route::post('/expedientes/{id}/resoluciones/siguiente/editor', [ResolucionController::class, 'iniciarEditor']);
    Route::post('/expedientes/{id}/resoluciones/siguiente', [ResolucionController::class, 'siguiente']);
    Route::get('/expedientes/{id}/resoluciones/ultima/pdf', [ResolucionController::class, 'ultimoPdf']);
    Route::get('/expedientes/{id}/resoluciones/{resolucionId}/pdf', [ResolucionController::class, 'pdf'])->whereNumber('resolucionId');
    Route::get('/expedientes/{id}/resoluciones/{resolucionId}/editor', [ResolucionController::class, 'editor']);
    Route::put('/expedientes/{id}/resoluciones/{resolucionId}/editor', [ResolucionController::class, 'guardarEditor']);
    Route::post('/expedientes/{id}/resoluciones/{resolucionId}/finalizar-editor', [ResolucionController::class, 'finalizarEditor']);
    Route::get('/expedientes/{id}/resoluciones/{resolucionId}/download', [ResolucionController::class, 'descargar']);
    Route::post('/expedientes/{id}/resoluciones/{resolucionId}/completar', [ResolucionController::class, 'completar']);
    Route::post('/expedientes/{id}/resoluciones/{resolucionId}/importaciones/convertir', [ResolucionImagenController::class, 'convertir'])
        ->middleware('throttle:10,1,resoluciones-convertir');
    Route::post('/expedientes/{id}/resoluciones/{resolucionId}/imagenes', [ResolucionImagenController::class, 'store'])
        ->middleware('throttle:120,1,resoluciones-imagenes');
    Route::get('/expedientes/{id}/resoluciones/{resolucionId}/imagenes/{imagen}', [ResolucionImagenController::class, 'show'])
        ->whereUuid('imagen')->name('resoluciones.imagenes.show');

    // Documentos endpoints
    Route::get('/expedientes/{id}/word', [DocumentoController::class, 'generateWord']);
    Route::get('/expedientes/{id}/pdf', [DocumentoController::class, 'generatePdf']);

    // Estadisticas endpoints
    Route::get('/estadisticas', [EstadisticasController::class, 'index']);
    Route::get('/estadisticas/expedientes-por-estado', [EstadisticasController::class, 'expedientesPorEstado']);
    Route::get('/estadisticas/expedientes-por-tipo', [EstadisticasController::class, 'expedientesPorMateria']);

    // Admin only routes
    Route::middleware('role:ADMIN')->group(function () {
        Route::get('/admin/cargas-masivas/items', [AdminCargaMasivaController::class, 'index']);
        Route::get('/admin/cargas-masivas/items/{item}', [AdminCargaMasivaController::class, 'show']);
        Route::delete('/admin/cargas-masivas/items/{item}', [AdminCargaMasivaController::class, 'destroy']);
        Route::get('/admin/cargas-masivas/items/{item}/download', [AdminCargaMasivaController::class, 'download']);
        Route::post('/admin/cargas-masivas/items/{item}/aprobar', [AdminCargaMasivaController::class, 'approve']);
        Route::post('/admin/cargas-masivas/items/{item}/reprocesar', [AdminCargaMasivaController::class, 'retry']);
        Route::get('/admin/cargas-masivas/configuracion', [AdminCargaMasivaController::class, 'configuration']);
        Route::put('/admin/cargas-masivas/configuracion', [AdminCargaMasivaController::class, 'updateConfiguration']);
        Route::get('/usuarios/roles', [UsuarioController::class, 'roles']);
        Route::apiResource('usuarios', UsuarioController::class);
        Route::get('/contacto', [ContactController::class, 'index']);
        Route::get('/contacto/{id}', [ContactController::class, 'show']);
        Route::delete('/contacto/{id}', [ContactController::class, 'destroy']);
    });
});
