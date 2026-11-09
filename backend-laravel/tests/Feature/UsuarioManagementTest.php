<?php

namespace Tests\Feature;

use App\Models\Role;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use PHPOpenSourceSaver\JWTAuth\Facades\JWTAuth;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;
use Tests\TestCase;

#[RequiresPhpExtension('pdo_sqlite')]
class UsuarioManagementTest extends TestCase
{
    use RefreshDatabase;

    public function test_seeders_assign_default_users_by_role_name_when_ids_are_reversed(): void
    {
        $userRole = Role::create(['nombre' => 'USUARIO']);
        $adminRole = Role::create(['nombre' => 'ADMIN']);

        $this->seed(DatabaseSeeder::class);

        $admin = User::query()->where('username', 'admin')->firstOrFail();
        $user = User::query()->where('username', 'usuario')->firstOrFail();
        $this->assertSame($adminRole->id, $admin->rol_id);
        $this->assertSame($userRole->id, $user->rol_id);
        $this->assertTrue(Hash::check('admin123', $admin->password));
        $this->assertTrue(Hash::check('usuario123', $user->password));
        $this->assertDatabaseCount('roles', 2);
    }

    public function test_admin_can_manage_users_with_the_actual_database_role_ids(): void
    {
        $userRole = Role::create(['nombre' => 'USUARIO']);
        [$admin, $token] = $this->admin();

        $this->withToken($token)->getJson('/api/usuarios/roles')
            ->assertOk()
            ->assertJsonFragment(['id' => $userRole->id, 'nombre' => 'USUARIO'])
            ->assertJsonFragment(['id' => $admin->rol_id, 'nombre' => 'ADMIN']);

        $created = $this->withToken($token)->postJson('/api/usuarios', [
            'nombre' => 'Operador de expedientes',
            'username' => 'operador',
            'password' => 'secret123',
            'rol_id' => $userRole->id,
        ])->assertCreated()
            ->assertJsonPath('usuario.rol.nombre', 'USUARIO')
            ->assertJsonMissingPath('usuario.password');

        $id = $created->json('usuario.id');
        $this->assertTrue(Hash::check('secret123', User::findOrFail($id)->password));
        $this->withToken($token)->getJson('/api/usuarios')
            ->assertOk()->assertJsonFragment(['username' => 'operador'])
            ->assertJsonMissingPath('0.password')->assertJsonMissingPath('1.password');

        $this->withToken($token)->putJson("/api/usuarios/{$id}", [
            'nombre' => 'Nuevo administrador',
            'username' => 'nuevo-admin',
            'password' => 'new-secret123',
            'rol_id' => $admin->rol_id,
        ])->assertOk()
            ->assertJsonPath('usuario.username', 'nuevo-admin')
            ->assertJsonPath('usuario.rol.nombre', 'ADMIN')
            ->assertJsonMissingPath('usuario.password');
        $this->assertTrue(Hash::check('new-secret123', User::findOrFail($id)->password));

        $this->withToken($token)->deleteJson("/api/usuarios/{$id}")->assertOk();
        $this->assertDatabaseMissing('users', ['id' => $id]);
    }

    public function test_an_empty_optional_password_preserves_the_existing_password(): void
    {
        [, $token] = $this->admin();
        $role = Role::create(['nombre' => 'USUARIO']);
        $user = $this->user($role, 'operador');
        $originalHash = $user->password;

        foreach ([null, ''] as $password) {
            $this->withToken($token)->putJson("/api/usuarios/{$user->id}", [
                'nombre' => 'Nombre actualizado',
                'password' => $password,
            ])->assertOk();
            $this->assertSame($originalHash, $user->fresh()->password);
        }
    }

    public function test_admin_cannot_delete_or_demote_the_current_account(): void
    {
        [$admin, $token] = $this->admin();
        $role = Role::create(['nombre' => 'USUARIO']);

        $this->withToken($token)->deleteJson("/api/usuarios/{$admin->id}")->assertStatus(400);
        $this->withToken($token)->putJson("/api/usuarios/{$admin->id}", ['rol_id' => $role->id])
            ->assertUnprocessable()->assertJsonValidationErrors('rol_id');
        $this->assertDatabaseHas('users', ['id' => $admin->id, 'rol_id' => $admin->rol_id]);
    }

    public function test_regular_users_cannot_manage_accounts_or_query_roles(): void
    {
        $role = Role::create(['nombre' => 'USUARIO']);
        $user = $this->user($role, 'operador');
        $token = JWTAuth::fromUser($user);

        $this->withToken($token)->getJson('/api/usuarios/roles')->assertForbidden();
        $this->withToken($token)->getJson('/api/usuarios')->assertForbidden();
        $this->withToken($token)->postJson('/api/usuarios', [])->assertForbidden();
        $this->withToken($token)->putJson("/api/usuarios/{$user->id}", [])->assertForbidden();
        $this->withToken($token)->deleteJson("/api/usuarios/{$user->id}")->assertForbidden();
        $this->assertModelExists($user);
    }

    public function test_a_request_authorized_before_a_concurrent_role_change_cannot_remove_the_last_admin(): void
    {
        [$lastAdmin] = $this->admin();
        $regularRole = Role::create(['nombre' => 'USUARIO']);
        $previousAdmin = $this->user($lastAdmin->rol, 'otro-admin');
        $previousAdmin->load('rol');
        $this->actingAs($previousAdmin, 'api');

        // La autorización ya vio ADMIN, pero otra petición acaba de cambiarlo.
        User::query()->whereKey($previousAdmin->id)->update(['rol_id' => $regularRole->id]);

        $this->putJson("/api/usuarios/{$lastAdmin->id}", ['rol_id' => $regularRole->id])
            ->assertUnprocessable()->assertJsonValidationErrors('rol_id');
        $this->deleteJson("/api/usuarios/{$lastAdmin->id}")
            ->assertUnprocessable()->assertJsonValidationErrors('rol_id');
        $this->assertDatabaseHas('users', ['id' => $lastAdmin->id, 'rol_id' => $lastAdmin->rol_id]);
    }

    /** @return array{User, string} */
    private function admin(): array
    {
        $role = Role::firstOrCreate(['nombre' => 'ADMIN']);
        $admin = $this->user($role, 'admin');

        return [$admin, JWTAuth::fromUser($admin)];
    }

    private function user(Role $role, string $username): User
    {
        return User::create([
            'nombre' => $username,
            'username' => $username,
            'password' => 'secret123',
            'rol_id' => $role->id,
        ]);
    }
}
