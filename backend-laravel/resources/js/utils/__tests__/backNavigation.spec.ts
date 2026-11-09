import { describe, expect, it } from 'vitest';
import { backDestination } from '@/utils/backNavigation';

describe('Volver dentro del flujo actual', () => {
  it('no regresa a formularios enviados ni al editor desde un expediente', () => {
    expect(backDestination('/expedientes/7', '/expedientes/nuevo')).toBe('/expedientes?accion=ver');
    expect(backDestination('/expedientes/7', '/expedientes/7/resoluciones/3/editar')).toBe('/expedientes?accion=ver');
  });

  it('conserva la acción de la lista desde la que se abrió el expediente', () => {
    expect(backDestination('/expedientes/7', '/expedientes?accion=actualizar')).toBe('/expedientes?accion=actualizar');
  });

  it('sale de los módulos al menú y no a otro módulo visitado', () => {
    expect(backDestination('/expedientes', '/carga-masiva')).toBe('/main');
    expect(backDestination('/carga-masiva', '/paneladmin')).toBe('/main');
  });

  it('mantiene el menú como inicio del flujo', () => {
    expect(backDestination('/main', '/expedientes')).toBeNull();
    expect(backDestination('/login', '/paneladmin')).toBeNull();
  });

  it('devuelve el alta al listado cuando se abrió desde allí', () => {
    expect(backDestination('/expedientes/nuevo', '/expedientes?accion=ver')).toBe('/expedientes?accion=ver');
    expect(backDestination('/expedientes/nuevo', '/login')).toBe('/main');
  });

  it('respeta el contexto de administración y destinos explícitos', () => {
    expect(backDestination('/paneladmin/usuarios/nuevo', '/main')).toBe('/paneladmin/usuarios');
    expect(backDestination('/paneladmin/usuarios', '/main')).toBe('/paneladmin');
    expect(backDestination('/otra', '//externo', '/main')).toBe('/main');
  });
});
