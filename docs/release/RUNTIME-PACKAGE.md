# Wayhearth runtime

Use Node 24.22 or later in the Node 24 release line. Install a versioned runtime tarball from [GitHub Releases](https://github.com/qadanm/wayhearth/releases) in your own project.

```sh
npm install --save-exact --ignore-scripts ./qadanm-wayhearth-runtime-0.1.1.tgz
npm exec -- wayhearth init-owner
npm exec -- wayhearth-server
```

Open the organizer at `http://127.0.0.1:8787/owner`. Use the access key in the private data directory. The default directory is `~/.local/share/wayhearth`. Set `WAYHEARTH_DATA_DIR` before initializing to use a different directory.

For configuration and backups, read [SELF-HOSTING.md](SELF-HOSTING.md). For authoring or integration, use [OWNER.md](OWNER.md) and [the agent API guide](docs/AGENT-API.md). Keep recipient URLs and calendar URLs in private storage.
