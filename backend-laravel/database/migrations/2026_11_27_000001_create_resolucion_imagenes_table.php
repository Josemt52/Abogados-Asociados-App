<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('resolucion_imagenes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            // Keep the storage location available to the cleaner after the parent is deleted.
            $table->foreignId('resolucion_id')->nullable()->constrained('resoluciones')->nullOnDelete();
            $table->uuid('import_id');
            $table->unsignedInteger('page_number');
            $table->string('source_document');
            $table->unsignedInteger('width');
            $table->unsignedInteger('height');
            $table->string('disk');
            $table->string('path');
            $table->string('mime_type', 40);
            $table->char('checksum', 64);
            $table->timestamps();
            $table->unique(['resolucion_id', 'import_id', 'page_number'], 'resolucion_imagenes_importacion_pagina');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('resolucion_imagenes');
    }
};
