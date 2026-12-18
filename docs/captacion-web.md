# Captación de solicitudes de Solvex Solar

## Uso comercial

- Daniel abre **CRM comercial → Captación solar → Web por asignar**. Los casos de la migración continúan en **Mi revisión**. La bandeja se consulta cada minuto mientras el CRM está visible y al volver a la pestaña.
- Buscar por referencia SVX-WEB, nombre, comuna, teléfono o campaña. Comparar las coincidencias antes de confirmar. Si ya existe una ficha, vincular para conservar el ejecutivo, el proyecto, la etapa comercial y la cotización. En caso de coincidencia con un cliente de la papelera, revisar esa ficha antes de crear otra.
- Para un cliente nuevo, elegir **Crear lead y asignar**, seleccionar responsable y confirmar. El número de cliente se genera al crear la ficha. La referencia del formulario permanece disponible por separado.
- El ejecutivo puede abrir **En cartera**, consultar el mensaje y el gasto declarado, pulsar **Cotizar** y programar el próximo contacto. Los archivos originales siguen en la casilla comercial. La referencia de la ficha identifica el correo con las boletas.
- El botón que abre WhatsApp por sí solo no confirma un envío ni genera un registro en esta bandeja.

## Puesta en marcha

1. Aplicar la migración de la bandeja web tras la de captación solar. La tabla privada de configuración arranca vacía y la función rechaza solicitudes sin autenticación.
2. En el directorio privado del dominio, fuera de public_html, generar 32 bytes aleatorios con un generador criptográfico. Guardar su representación hexadecimal en un archivo PHP llamado `crm-key.php` que devuelva esa cadena y solo pueda leer el usuario del servicio. Guardar únicamente el SHA-256 binario de esa cadena y el identificador verificado de Daniel en `private.website_inbox`. Nunca reutilizar la clave SMTP. Mantener la clave fuera de Git y del navegador.
3. Publicar el CRM y cargar `crm-web.php` en el mismo directorio privado. Probar con `php crm-web.php --probe`. Debe responder «CRM listo» sin crear registros ni enviar correos. Conservar una copia del formulario anterior y activar el nuevo `form.php` mediante reemplazo atómico. Mantener la configuración existente del correo.
4. Comprobar la disponibilidad de `/contacto.php` mediante GET y verificar la primera solicitud real cotejando su referencia con el correo. El sistema procesa solicitudes nuevas. No importa automáticamente correos anteriores.

## Continuidad y privacidad

- Si falla SMTP, se informa al visitante y no se publica el caso. Si el correo se acepta y el CRM está temporalmente caído, el envío queda en una cola privada de Hostinger. Las aperturas del formulario y los nuevos envíos reintentan la entrega cuando han pasado dos minutos. El proceso solo borra una entrada al recibir confirmación de su misma referencia.
- Para procesar pendientes sin tráfico se puede programar `php crm-web.php` cada cinco minutos en el directorio privado. El comando informa solo el número de pendientes. Los archivos .tmp antiguos requieren comparar su referencia con el correo antes de decidir si corresponde reintentar. No publicar la cola, las boletas ni los registros.
- La función de ingreso no da permisos de lectura de la cartera. Los casos pendientes quedan visibles solo para su revisor. Al resolverse aplican los permisos de cartera existentes. Solo Carol supervisa toda la cartera. Daniel recibe las solicitudes web y cada ejecutivo ve sus clientes. Para evitar duplicados, un revisor puede vincular una coincidencia externa por teléfono o correo sin consultar su ficha. El selector muestra únicamente el número de cliente, el responsable y el campo coincidente.
- Para detener la integración restaurar el formulario anterior, conservar la cola y comprobar los correos pendientes por referencia.

## Pruebas sin envíos reales

- `node "sitio web solvex/tests/contact.test.mjs"` simula HTTP, SMTP y el receptor de solicitudes.
- `node supabase/tests/website-inbox.mjs` usa PostgreSQL en memoria. El archivo incluye la instrucción para instalar su dependencia aislada.
- `node tests/run.mjs` valida la aplicación y la asociación de solicitudes con clientes y proyectos.
