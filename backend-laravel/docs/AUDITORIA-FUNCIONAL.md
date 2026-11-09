# Auditoría funcional — 9 de noviembre de 2026

Revisión del código y de los flujos de administración, sesiones, navegación y edición de resoluciones. Los cambios se implementaron en esta copia del proyecto. No se realizó un despliegue ni se modificaron datos de producción.

## Hallazgos corregidos

| Área | Problema encontrado | Comportamiento actualizado |
| --- | --- | --- |
| Revisión de documentos | No había una opción para descartar documentos sin información suficiente. | Botón Eliminar con confirmación y permiso ADMIN; elimina la carga y el archivo privado, actualiza los contadores y ajusta la paginación. Rechaza documentos registrados o en procesamiento. |
| Duplicados | Al descartar una carga debe conservarse el expediente que ya existe. | Se conserva el expediente y sus archivos; la marca de revisión refleja los duplicados que todavía quedan pendientes. Se bloquea el lote para serializar eliminaciones concurrentes. |
| Usuarios | Las pantallas de usuarios existían sin rutas ni navegación desde el panel. | Pestaña Gestión de usuarios, listado, búsqueda, creación, edición, cambio de contraseña/rol y eliminación con confirmación. |
| Roles y contraseñas | La interfaz y el seeder dependían de IDs de roles fijos; enviar una contraseña opcional vacía podía reemplazar el valor existente. | Los roles se obtienen por nombre/ID real. Una contraseña vacía conserva el hash actual. La cuenta propia no puede eliminarse ni perder el rol ADMIN; se protege al último administrador también ante solicitudes concurrentes. |
| Restauración de sesión | El navegador confiaba en el usuario/rol guardado sin comprobar la sesión con el servidor al navegar. | Las rutas protegidas validan el JWT y el rol actual mediante `/api/auth/me`. Los tokens vencidos se descartan preventivamente. |
| Expiración y pestañas | La reacción al cierre de sesión estaba limitada al layout principal; administración y editor podían conservar la vista. Una respuesta 401 tardía podía cerrar una sesión nueva. | Reacción global al cierre/expiración, sincronización entre pestañas y comprobación del token de la petición antes de cerrar la sesión por un 401. |
| Volver atrás | El historial podía devolver a formularios enviados, al editor anterior o a otro módulo. | El botón vuelve al contexto del flujo: listado con su acción, detalle, administración o menú. Crear un expediente reemplaza la pantalla de alta en el historial. |
| Foco del editor | Los márgenes y los espacios vacíos de la hoja no permitían iniciar la escritura de forma cómoda. El foco diferido podía perder las primeras teclas al escribir rápido. | Área de escritura ampliada, borde/foco visibles y foco inmediato al pulsar la hoja, sin interferir con la cabecera, la selección ni el formato elegido. |
| Guardado y salida del editor | Cambiar a otra resolución en la misma ruta podía perder cambios; faltaba un atajo de guardado. | Confirmación de cambios pendientes al cambiar de resolución, protección durante guardado/finalización y Ctrl/⌘+S. La salida al login sigue disponible si la sesión termina. |
| Errores de conflicto | Algunas acciones devolvían HTTP 409 sin mostrar el motivo. | El cliente presenta el mensaje del servidor y permite actualizar o reintentar. |

## Comprobaciones

- Pruebas Laravel con SQLite en memoria: autenticación, revocación al salir, tokens vencidos, roles vigentes, CRUD de usuarios, eliminación de documentos, conservación de expedientes y rollback si falla el almacenamiento.
- Pruebas Vue: rutas protegidas, sincronización de sesión, respuestas 401 tardías, destinos de navegación, gestión de usuarios, confirmación de eliminación, paginación y editor.
- Comprobación de TypeScript y compilación de producción.
- Prueba de interfaz en Chromium con respuestas API ficticias para revisar administración y edición sin tocar datos reales. Las pruebas de integración de Laravel cubren el backend por separado.

## Alcance y límites

El proyecto utiliza el guard `api` con JWT (`php-open-source-saver/jwt-auth`); no utiliza Laravel Sanctum. Se corrigió la implementación existente sin cambiar el mecanismo de autenticación.

El token permanece en `localStorage`, como en la arquitectura original. No se añadió renovación automática: al expirar se solicita iniciar sesión. El endpoint de refresh está protegido por `auth:api` y no permite recuperar un token que ya venció.

Las pruebas de base de datos locales usan SQLite, por lo que no reproducen la concurrencia real de MySQL. Los bloqueos de las operaciones administrativas se revisaron en código. Esta revisión funcional no equivale a una prueba de penetración ni verifica la configuración del servidor de producción.
