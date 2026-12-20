# Fotomontajes de Solvex

Desde una propuesta emitida con paneles, abre **Fotomontaje** o entra por **Revisar y enviar**. Elige una foto del techo y ubica el conjunto en **Manual**, o carga un trabajo terminado en **Ya lo tengo**. Verifica el número de módulos, la posición y los obstáculos. Al aprobar, la misma imagen se incluye en el correo y en una página adicional del PDF. Una nueva versión requiere su propia aprobación. Para imprimir el anexo usa el PDF descargado.

## Conexión pendiente

El editor funciona con el agente desactivado. El laboratorio de Gemini en desarrollo es independiente. Para habilitar un proveedor compatible, configura en el servidor las variables siguientes y vuelve a desplegar.

| Variable | Uso |
| --- | --- |
| SOLVEX_ROOF_URL | URL HTTPS completa del agente sin parámetros ni credenciales |
| SOLVEX_ROOF_KEY | Secreto de autenticación del servidor, nunca público |
| SOLVEX_ROOF_PROVIDER | Nombre que verá el ejecutivo al autorizar el uso de la foto |
| SOLVEX_ROOF_ENABLED | Solo el valor literal true habilita el agente. Desactivar para volver al modo manual. |

Se requiere la migración 20261220182000_quote_montages.sql y el mismo SOLVEX_DELIVERY_SECRET usado por el servicio de correo.

El servidor hace un POST con autorización Bearer y contenido JSON. Usa la cantidad de la cotización guardada y normaliza la foto como JPEG sin metadatos. El proveedor debe aceptar el contrato siguiente.

```json
{"panels":8,"prompt":"Instrucciones del fotomontaje","image":"BASE64","mime":"image/jpeg","store":false}
```

La respuesta HTTP 200 debe incluir la imagen completa en base64 sin prefijo y la cantidad solicitada.

```json
{"panels":8,"image":"BASE64","mime":"image/jpeg"}
```

También se admite image/png. Límite de respuesta de 7 MB y tiempo máximo de 85 segundos sin reintento automático. Hasta cinco solicitudes por ejecutivo y día de Chile, incluyendo fallos del proveedor. El número devuelto se valida contra el folio. La revisión del ejecutivo comprueba visualmente el conteo real y la geometría. La simulación es referencial.

Antes de activar, verifica las condiciones de tratamiento de imágenes y el coste del proveedor. El campo store es una solicitud al agente. El sistema no controla su retención. Prueba con una foto ficticia, verifica que se pueda descartar el resultado y revisa el anexo del PDF antes de guardar una propuesta de cliente.

## Verificación

Ejecuta `node tests/montage.test.mjs` para probar el flujo con un proveedor simulado y sin envíos de correo. La tabla privada retiene solo la imagen aprobada por folio. El borrado definitivo de la cotización elimina su montaje. La foto original permanece en el navegador en modo manual. La opción con IA solo envía la foto al generar con permiso explícito.
