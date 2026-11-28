<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('resoluciones', function (Blueprint $table): void {
            $table->longText('pdf_data')->nullable()->after('documento_data');
        });
    }

    public function down(): void
    {
        Schema::table('resoluciones', function (Blueprint $table): void {
            $table->dropColumn('pdf_data');
        });
    }
};
