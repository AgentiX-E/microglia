# @agentix-e/microglia-ui

**Microglia's headless presentation half:** a component catalogue, the line language a report is
written in, two renderers that must agree, and the AG-UI decoder. No DOM, no framework, no runtime
dependency beyond the SDK.

```bash
npm install @agentix-e/microglia-ui
```

## Entry points

| Subpath | Contents |
|---|---|
| `@agentix-e/microglia-ui` | the catalogue, the line language and both renderers |
| `@agentix-e/microglia-ui/agui` | AG-UI stream encoder and decoder |
| `@agentix-e/microglia-ui/catalog` | the component catalogue |
| `@agentix-e/microglia-ui/openui` | OpenUI line rendering |

## Runtime

- Node 20.11 or newer (`engines.node >=20.11.0`), ESM only. CI runs on Node 22.x.
- Runtime dependency: `@agentix-e/microglia` only.

## Links

- [Repository](https://github.com/AgentiX-E/microglia)
- [User guide](https://github.com/AgentiX-E/microglia/blob/master/docs/USER-GUIDE.md)
- [Architecture](https://github.com/AgentiX-E/microglia/blob/master/docs/ARCHITECTURE.md)

## Licence

MIT.
