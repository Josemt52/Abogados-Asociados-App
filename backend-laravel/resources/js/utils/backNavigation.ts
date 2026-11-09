// El botón de la aplicación vuelve al contexto del flujo actual. El historial
// del navegador también puede contener formularios enviados u otros módulos.
export const backDestination = (path: string, previous: unknown, fallback?: string): string | null => {
  if (path === '/login' || path === '/main') return null;
  if (fallback) return path === fallback ? null : fallback;

  const previousPath = typeof previous === 'string' && previous.startsWith('/') && !previous.startsWith('//')
    ? previous.split(/[?#]/)[0]
    : null;

  if (path === '/expedientes/nuevo') {
    return previousPath === '/expedientes' ? String(previous) : '/main';
  }
  const editMatch = path.match(/^\/expedientes\/([^/]+)\/editar$/);
  if (editMatch) return `/expedientes/${editMatch[1]}`;

  if (/^\/expedientes\/[^/]+$/.test(path)) {
    return previousPath === '/expedientes' ? String(previous) : '/expedientes?accion=ver';
  }
  if (path === '/paneladmin/usuarios/nuevo') return '/paneladmin/usuarios';
  if (path.startsWith('/paneladmin/')) return '/paneladmin';
  return '/main';
};
