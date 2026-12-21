import { readFile, writeFile } from 'node:fs/promises';

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
let manifest = await readFile(manifestPath, 'utf8');

const requiredPermissions = [
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
];

for (const permission of requiredPermissions) {
  const escaped = permission.replaceAll('.', '\\.');
  const pattern = new RegExp('<uses-permission\\b[^>]*android:name=["\\']' + escaped + '["\\'][^>]*/?>');
  if (!pattern.test(manifest)) {
    const applicationTag = manifest.match(/\\s*<application\\b/);
    if (!applicationTag || applicationTag.index === undefined) {
      throw new Error('AndroidManifest.xml has no application tag; refusing to write an invalid manifest.');
    }
    const declaration = '    <uses-permission android:name="' + permission + '" />\\n';
    manifest = manifest.slice(0, applicationTag.index) + declaration + manifest.slice(applicationTag.index);
  }
}

await writeFile(manifestPath, manifest, 'utf8');
console.log('Verified Android microphone permissions: ' + requiredPermissions.join(', '));
