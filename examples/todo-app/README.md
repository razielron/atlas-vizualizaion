# todo-app — Atlas demo fixture

A deliberately small TypeScript app that exercises every built-in Atlas design so
you can watch a change render as a layered visual diff.

| File | Design it demonstrates |
|---|---|
| `src/store/todoStore.ts` | **Store** (zustand) — state `todos`/`filter`, actions `addTodo`/`toggle`/`clearDone` |
| `src/factory/shapeFactory.ts` | **Factory** — `createShape` → `Circle`/`Square`/`Triangle` |
| `src/models/user.ts` | **Data model** — `User` entity |
| `src/api/routes.ts` | **API surface** — `GET/POST /todos` (also subscribes to the store) |
| `src/services/notify.ts` | **Data flow** — emits/consumes the `todo:created` event |

## Try the flagship review scenario

```bash
cp -r examples/todo-app /tmp/todo-app && cd /tmp/todo-app
git init -q && git add -A && git commit -qm baseline
node /path/to/atlas/dist/cli.js scan .
```

Now make an "agent" change with two requested edits and three side effects:

- **requested:** add `archived` state + `archiveTodo` action to the store; add
  `router.delete("/todos/:id", …)` to the API;
- **side effects (unrequested):** add a `Hexagon` to the factory; add a `role`
  field to `User`; add `notifyArchived` to the notify service.

```bash
node /path/to/atlas/dist/cli.js recap . \
  --intent "add archive support to the todo store and a DELETE /todos/:id route" \
  --paths "src/store/**,src/api/**" --open
```

Atlas will call this a **design-level** change and put the three side-effect files
front and center — exactly the unrequested-change fear, made visible.
