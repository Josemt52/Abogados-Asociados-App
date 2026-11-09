<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Role;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class UsuarioController extends Controller
{
    public function roles()
    {
        return response()->json(Role::query()->orderBy('nombre')->get(['id', 'nombre']));
    }

    /**
     * Display a listing of users.
     */
    public function index()
    {
        $usuarios = User::with('rol')->get();

        return response()->json($usuarios);
    }

    /**
     * Store a newly created user.
     */
    public function store(Request $request)
    {
        $validated = $request->validate([
            'nombre' => 'required|string|max:255',
            'username' => 'required|string|max:255|unique:users',
            'password' => 'required|string|min:6',
            'rol_id' => 'required|exists:roles,id',
        ]);

        $validated['password'] = Hash::make($validated['password']);

        $usuario = User::create($validated);
        $usuario->load('rol');

        return response()->json([
            'message' => 'Usuario creado exitosamente',
            'usuario' => $usuario,
        ], 201);
    }

    /**
     * Display the specified user.
     */
    public function show(string $id)
    {
        $usuario = User::with('rol')->findOrFail($id);

        return response()->json($usuario);
    }

    /**
     * Update the specified user.
     */
    public function update(Request $request, string $id)
    {
        $usuario = User::findOrFail($id);

        $validated = $request->validate([
            'nombre' => 'sometimes|required|string|max:255',
            'username' => [
                'sometimes',
                'required',
                'string',
                'max:255',
                Rule::unique('users')->ignore($usuario->id),
            ],
            'password' => 'sometimes|nullable|string|min:6',
            'rol_id' => 'sometimes|required|exists:roles,id',
        ]);

        if (filled($validated['password'] ?? null)) {
            $validated['password'] = Hash::make($validated['password']);
        } else {
            unset($validated['password']);
        }

        $usuario = DB::transaction(function () use ($id, $validated) {
            // Serializar los cambios de administradores evita que dos peticiones
            // concurrentes eliminen o degraden a los últimos administradores.
            $adminRole = Role::query()->where('nombre', 'ADMIN')->lockForUpdate()->first();
            $usuario = User::findOrFail($id);

            if (isset($validated['rol_id']) && (int) $validated['rol_id'] !== (int) $usuario->rol_id) {
                if ((int) auth('api')->id() === (int) $usuario->id) {
                    throw ValidationException::withMessages([
                        'rol_id' => 'No puedes cambiar tu propio rol de administrador.',
                    ]);
                }

                $this->ensureAnotherAdmin($usuario, $adminRole);
            }

            $usuario->update($validated);

            return $usuario->load('rol');
        });

        return response()->json([
            'message' => 'Usuario actualizado exitosamente',
            'usuario' => $usuario,
        ]);
    }

    /**
     * Remove the specified user.
     */
    public function destroy(string $id)
    {
        $usuario = User::findOrFail($id);

        // Evitar que el usuario se elimine a sí mismo
        /** @var \App\Models\User|null $currentUser */
        $currentUser = auth('api')->user();
        if ($currentUser && $usuario->id == $currentUser->id) {
            return response()->json([
                'error' => 'No puedes eliminar tu propio usuario',
            ], 400);
        }

        DB::transaction(function () use ($id): void {
            $adminRole = Role::query()->where('nombre', 'ADMIN')->lockForUpdate()->first();
            $usuario = User::findOrFail($id);
            $this->ensureAnotherAdmin($usuario, $adminRole);
            $usuario->delete();
        });

        return response()->json([
            'message' => 'Usuario eliminado exitosamente',
        ]);
    }

    private function ensureAnotherAdmin(User $usuario, ?Role $adminRole): void
    {
        if ($adminRole && (int) $usuario->rol_id === (int) $adminRole->id
            && !User::query()->where('rol_id', $adminRole->id)->whereKeyNot($usuario->id)->exists()) {
            throw ValidationException::withMessages([
                'rol_id' => 'El sistema debe conservar al menos un administrador.',
            ]);
        }
    }
}
