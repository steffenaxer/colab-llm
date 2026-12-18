// Windows path to the path WSL sees it under: C:\Users\x\f.py -> /mnt/c/Users/x/f.py

function toWslPath(windowsPath) {
  const match = /^([A-Za-z]):[\\/](.*)$/.exec(windowsPath);
  if (!match) throw new Error(`Not an absolute Windows path: ${windowsPath}`);
  return `/mnt/${match[1].toLowerCase()}/${match[2].replaceAll("\\", "/")}`;
}

module.exports = { toWslPath };
