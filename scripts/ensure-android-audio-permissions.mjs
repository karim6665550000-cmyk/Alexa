import { readFile, writeFile } from 'node:fs/promises';

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
let manifest = await readFile(manifestPath, 'utf8');

const requiredPermissions = [
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
];

for (const permission of requiredPermissions) {
  const declaration = `<uses-permission android:name="${permission}" />`;
  if (!manifest.includes('android:name="' + permission + '"')) {
    const applicationIndex = manifest.indexOf('<application');
    if (applicationIndex < 0) {
      throw new Error('AndroidManifest.xml has no application tag; refusing to write an invalid manifest.');
    }
    manifest = manifest.slice(0, applicationIndex)
      + '    ' + declaration + '\n'
      + manifest.slice(applicationIndex);
  }
}

await writeFile(manifestPath, manifest, 'utf8');
console.log('Verified Android microphone permissions: ' + requiredPermissions.join(', '));
