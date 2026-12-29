# <a href="https://docs.trmregistry.com/"><img src="https://github.com/RegestaItalia/trm-docs/raw/main/docs/assets/logo.png" height="40" alt="TRM"></a>

[![Contributor Covenant](https://img.shields.io/badge/Contributor%20Covenant-1.3.0-4baaaa.svg)](https://github.com/RegestaItalia/trm-docs/blob/main/docs/CODE_OF_CONDUCT.md)
[![trm-gui License](https://img.shields.io/github/license/RegestaItalia/trm-gui)](https://github.com/RegestaItalia/trm-gui)
[![trm-gui Latest version](https://img.shields.io/github/v/release/RegestaItalia/trm-gui)](https://github.com/RegestaItalia/trm-gui/releases/latest)
[![trm-gui Downloads](https://img.shields.io/github/downloads/RegestaItalia/trm-gui/total)](https://github.com/RegestaItalia/trm-gui/releases)
[![View Code Wiki](https://assets.codewiki.google/readme-badge/static.svg)](https://codewiki.google/github.com/regestaitalia/trm-docs)

| 🚀 This project is funded and maintained by 🏦  | 🔗                                                             |
|-------------------------------------------------|----------------------------------------------------------------|
| Regesta S.p.A.                                  | [https://www.regestaitalia.eu/](https://www.regestaitalia.eu/) |
| Clarex S.r.l.                                   | [https://www.clarex.it/](https://www.clarex.it/)               |

[trm-gui](https://github.com/RegestaItalia/trm-gui) is the desktop application (**TRM GUI**) of TRM, for macOS and Windows.

🚚 **TRM (Transport Request Manager)** is an open-source package manager for SAP ABAP that publishes, installs, updates, and uninstalls versioned software through CTS transports.

<p align="center">
  <img src="https://github.com/RegestaItalia/trm-docs/raw/main/docs/assets/logo.png" alt="TRM Logo" />
</p>

TRM introduces **package-based software delivery** to the SAP ecosystem, bringing with it semantic versioning, dependency management, and automated deployment activities.

<p align="center">
  <img src="docs/assets/dashboard.png" alt="TRM GUI dashboard: the packages installed on the connected SAP system, with their version, SAP package and transport">
</p>

# Architecture Overview

`trm-gui` is a **TRM Client** with a graphical interface: it runs on the local machine and connects SAP systems with registries, like the command-line client does.

<p align="center">
  <img src="https://raw.githubusercontent.com/RegestaItalia/trm-docs/main/docs/assets/architecture.svg" alt="TRM architecture: the TRM Client connects to a registry (trmregistry.com or custom) over HTTPS and to trm-server on the SAP system through RFC, REST (trm-rest) or a custom plugin">
</p>

- [**trm-client**](https://github.com/RegestaItalia/trm-client): Command-line interface of TRM, `trm-gui` is built on it and runs the same commands
- [**trm-core**](https://github.com/RegestaItalia/trm-core): Core library used by the clients, it implements the publish, install, and uninstall workflows
- [**trm-server**](https://github.com/RegestaItalia/trm-server): Collection of APIs installed on source and target systems
- [**trm-rest**](https://github.com/RegestaItalia/trm-rest): REST wrapper of trm-server, required only for REST connections
- [**Registry**](https://trmregistry.com/): Where package releases are published and downloaded from, either the public registry or a custom one

---

# Features

- **Dashboard** of the packages installed on the connected system, with available updates and dirty packages
- **Install, update, publish, and uninstall** packages, with guided prompts and live progress
- **Import and export** packages as local `.trm` files, for offline installations
- **Browse registries**: README, license, versions, dependencies, manifest, and contents of each package
- **Compare** the packages installed on different systems, or two releases of a package (on the public registry, comparing releases requires a Pro plan)
- **Manage** system aliases, registries, and distribution tags
- **Logs** of the actions you run

---

# What is TRM?

TRM is a software that transforms how custom ABAP developments are published, installed, and maintained across SAP landscapes.
Inspired by modern package managers, TRM introduces a declarative, version-controlled, and automated way to manage your SAP transports.

With TRM, you can:

- **Define a manifest** for each ABAP package (similar to `package.json` with Node.js or `pom.xml` with Maven)
- **Version your products** ([SemVer](https://semver.org/) compliance)
- **Declare dependencies** (to other TRM packages, SAP standard objects, or customizing data)
- **Automate post-install activities**, such as client dependant customizing, cache invalidation etc.
- **Validate system requirements** prior to installation
- **Compare versions** of the same product across multiple SAP systems (in or outside the same landscape)
- **Distribute** your product release to the public or to a restricted number of users:
  - Registry (e.g., [trmregistry.com](https://trmregistry.com) or private registry)
  - Local `.trm` files for offline installations

## Modern approach for ABAP

- Publish ABAP packages from a **central development system**
- Deliver packages to target systems (outside of the original landscape e.g. customers development system) in a few clicks (or with the CLI, also in a pipeline)
- Full support for **workbench objects**, **customizing**, and **translations**

## Structured Manifest

Each package includes a `manifest.json` that declares:

- Version and metadata
- System requirements
- Dependencies
- Post-install scripts

# Documentation

Full documentation can be seen at [https://docs.trmregistry.com/](https://docs.trmregistry.com).

---

# Setup

`trm-gui` includes everything it needs to run: Node.js and `trm-client` don't have to be installed.

Download the installer from the [latest release](https://github.com/RegestaItalia/trm-gui/releases/latest):

| Operating system      | File                              |
|-----------------------|-----------------------------------|
| macOS (Apple silicon) | `TRM-GUI-<version>-arm64-mac.dmg` |
| macOS (Intel)         | `TRM-GUI-<version>-x64-mac.dmg`   |
| Windows (x64)         | `TRM-GUI-<version>-x64.exe`       |

> ⚠️ **Note**: The installers are not signed, so macOS and Windows show a warning the first time.

## macOS

1. Open the `.dmg` file and drag **TRM GUI** to **Applications**
2. On the first install only, remove the quarantine attribute, as macOS blocks unsigned applications downloaded from the internet. The command can be copied from the `Copy command.txt` file in the installer window:

```bash
xattr -dr com.apple.quarantine "/Applications/TRM GUI.app"
```

3. Open **TRM GUI** from **Applications**

## Windows

1. Run the `.exe` file
2. If Microsoft Defender SmartScreen shows a warning, select **More info** > **Run anyway**

## Updates

**TRM GUI** checks for a new version when it starts, and can download and open its installer. On macOS, drag **TRM GUI** to **Applications** again and replace the existing one: the quarantine command is only needed on the first install.

## Connect to SAP

The SAP system should have [trm-server installed](https://docs.trmregistry.com/server/setup/), and trm-rest too for REST connections.

- **REST** is available immediately, no additional step is required
- **SAP BTP** and **RFC** need an additional npm package, installed globally with [Node.js and npm](https://nodejs.org/en/download)

The packages are the same used by the command-line client: see [Client setup](https://docs.trmregistry.com/client/setup/) for how to install them, and for the details of each connection type.

If a connection type is not shown after installing its package, set **Settings** > **npm** > **Global modules path** to the path returned by the following command, then restart **TRM GUI**:

```bash
npm root -g
```

---

# Development

To contribute to `trm-gui`, fork the repository, clone your fork, and install the dependencies:

```bash
git clone https://github.com/RegestaItalia/trm-gui.git
cd trm-gui
npm ci
```

The project requires Node.js 22.12.0 or newer (22.x). Start the application in development mode:

```bash
npm run dev
```

Before submitting a change, compile the project:

```bash
npm run build
```

Development guides for specific areas of the codebase are available in [`docs/development`](docs/development/). Follow the relevant guide when your change affects one of those areas. The same guides are available to AI coding agents as [Agent Skills](docs/development/agent-skills.md).

# Contributing

Like every other TRM open-source projects, contributions are always welcomed ❤️.

Make sure to open an issue first.

Contributions will be merged upon approval.

[Click here](https://docs.trmregistry.com/#/CONTRIBUTING) for the full list of TRM contribution guidelines.

[<img src="https://trmregistry.com/public/contributors?image=true">](https://docs.trmregistry.com/#/?id=contributors)
