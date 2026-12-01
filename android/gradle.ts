const task = process.argv[2];
if (!['assembleDebug', 'assembleRelease', 'installRelease'].includes(task)) throw new Error('Invalid Android task');
const wrapper = process.platform === 'win32' ? ['cmd.exe', '/d', '/c', '.\\gradlew.bat'] : ['./gradlew'];
const result = Bun.spawnSync([...wrapper, ':app:' + task], {
  cwd: import.meta.dir, stdout: 'inherit', stderr: 'inherit', stdin: 'inherit',
});
process.exit(result.exitCode);
