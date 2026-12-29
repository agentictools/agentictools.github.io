# agentictools

Build a tool definition for a language model from a form, or check one you already have.

**Use it: https://agentictools.github.io**

- Set the name, type, description, allowed values and required flag for each parameter
- Get JSON Schema, OpenAI Chat Completions, OpenAI Responses or Anthropic Messages format
- Paste one tool, a list, or a request with a `tools` list, and get errors and warnings with their paths

The checker finds invalid names, unknown types, arrays with no `items`, `required` names that do not exist, allowed values of the wrong type, duplicate tools, missing descriptions, and schemas that break OpenAI strict mode.

## Limits

- The builder makes flat parameters. Object parameters and lists of objects have no inner fields, so add those by hand.
- Allowed values cannot contain commas.
- The checker covers common mistakes, not the whole JSON Schema specification.
- Provider formats change. Check the current API reference if a request is rejected.

Independent project. Not affiliated with OpenAI or Anthropic.

## Develop

```sh
npm test        # needs Node 20 or later
npm start       # http://localhost:8000
```

There is no build step and there are no dependencies.

## License

MIT
