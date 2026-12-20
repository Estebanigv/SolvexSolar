import {build} from 'esbuild';
import {mkdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
mkdirSync('.sites-runtime',{recursive:true});
for (const name of ['quote-mail','whatsapp','push','crm-views','crm-load','crm-work','crm','panel-savings','new-quote','proposal-pagination','quote-email-editing','quote-pending','quote-progress','member-create','technical-documents','customer-review','client-search','bill-camera','bill-barcode-wasm','passkeys','electricity-distributors','meeting-savings','commercial-rounding','proposal-elements','proposal-style','proposal-editor','app-install','gemini','automatic-savings','additional-services','google-geocoding','quote-issuance','quote-validation','projection','panel-costs','productivity','bill-backup','cne','management-dashboard','bill-barcode','profile-compatibility','password-change','member-color','activity','commercial','proposal-document','quote-history','quote','energy','bill-file','bill-extraction','bill-ocr','geocoding','request-origin']) {
  await build({entryPoints:[`tests/${name}.test.ts`],outfile:`.sites-runtime/${name}-test.cjs`,bundle:true,platform:'node',format:'cjs',jsx:'automatic',loader:{'.css':'empty'}});
  const result=spawnSync(process.execPath,[`.sites-runtime/${name}-test.cjs`],{stdio:'inherit'});
  if (result.status !== 0) process.exit(result.status ?? 1);
}

await import('./members-route.test.mjs');
await import('./member-create-route.test.mjs');

await import('./activity-route.test.mjs');

await import('./proposal-style-route.test.mjs');

await import('./quote-issue-route.test.mjs');
await import('./montage.test.mjs');
await import('./quote-trash.test.mjs');

await import('./crm-route.test.mjs');
await import('./crm-access.test.mjs');
