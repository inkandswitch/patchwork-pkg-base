# tasks

Work done for you by another machine, or by your own browser in the background, kept in
Automerge documents. There are three things:

- A **task** is a document: where its code is (`importUrl`, anything `import()` takes: a package
  file, a `data:` URL), its `input`, the `key` it was asked under, and `runs`, the list of what has
  happened to it.
- A **queue** is a document listing the tasks asked of it that have not ended, each under its key.
  Whoever can write a queue can ask it for work and stop that work; whoever serves it runs that
  work. Ask only queues whose servers you trust with the input.
- A **pool** is the one set of workers a machine has: the tab of a browser profile that holds a
  Web Lock. It serves the queues it is told to, and has labels saying what kind of machine it is
  (`browser`, and `pool:<its id>`); it takes only a task whose `needs` it has every one of.

This is the core of the package: the queue datatype, the browser's pool and the background component
that starts it, and the client other tools ask through (the `tasks-next` library). The rest of the
package (the badge and the queue browser, the Node host, and the agent's `task_run` tool and
running-tasks skill) comes in a second change, built on this one. Nothing here needs it: a tool asks
for work, and this browser's pool does it, with the core alone.

## The documents, and their mark

Queues and tasks belong to a person, or to the app, never to the document they do work for. Each
says so in its `@patchwork`, with `draftContent: false` beside its type (`task-queue-next` for a
queue, `task-next` for a task): the mark Patchwork's drafts read (once patchwork-base's
`drafts-app-global-docs` change is deployed) so as never to fork a document, since a queue or a
task copied into a draft is one no pool reads. A queue made before queues said so is marked the
next time it is asked for work, found as someone's own (`ownQueue`), or told which document it is
for (`markQueueFor`). So, for now, is a queue made from Patchwork's list of new documents (which
lists the queue datatype once the queue browser, in the second change, is here): the
queue datatype's `init` writes the mark, but core's `createDocOfDatatype2` then replaces all of
`@patchwork`, so such a queue is unmarked until its first ask outside a draft (an ask in a draft
lands in the draft's copy of it, which no pool reads). A document task code makes to hand its asker
results says the same (`'@patchwork': { draftContent: false }`); pools and readers that know
nothing of the mark read every one of these documents as before.

Only records are written: an asker lists a task under a key, or appends a stop to its `runs`; a
pool takes a task by appending a run, and later completes that run with how it went. Everything
else (who holds a task, whether it has ended, how) is read from that list and from what is heard
on the task's channel, where a pool says every two seconds that each of its runs is going on.
The promise: **at least once** (a pool that falls silent for ten seconds has its task taken
again), **a throw is final** (the task fails, once, and is not run again for it), and **a stop is
hard** (five seconds after code is told to stop, its worker is ended whatever it is doing).
A run that ends because its pool did (the pool was stopped, its tab closed, reloaded or frozen)
is recorded `interrupted`: the task is taken again, from its beginning, and that counts against
nothing. A run a pool lost without meaning to (its worker died, the tab crashed) is `lost`, and
a task's third loss fails it, unless a later run already has the task. Code that the pool which
took a task cannot load at all (a kind of url that machine cannot import, a name only a browser's
import map has) is `declined` there and waits for a pool that can load it; say what a task needs
(`needs`) so that it is not tried there in the first place. Code that fails to load for any other
reason (a file that is not there, a syntax error) fails the task as a throw does.
One more about documents: **what a task is handed can be found** (its `ctx.repo.find` waits
for a document that has not arrived yet, for about half a minute, instead of rejecting at once).
What a task writes is in its worker's Repo before its run's ending is said, and reaches the
host's Repo over the pipe (see Offline and partition), normally within milliseconds, and others as
that Repo syncs it. That is not promised by the time the work resolves, so a reader waits for it
as for any document made elsewhere (`findWhenThere`, or a handle's changes). What a worker had not
yet sent over its pipe when its host went (a tab closed) is lost with it: the worker keeps
nothing, and keeping it is left to the Repo.

**Mostly once**: asked of a queue that several of a person's devices serve, a task runs on one of
them, once, unless the device running it dies part way, or two devices cannot hear each other at
the moment it is listed, and then it runs again, as at least once promises. How pools keep from
taking the same task is advice, not a rule (`src/task-advice.js`). Each pool serving a queue says,
every two seconds and whenever it changes, how many slots it has and how many are busy. A pool
ranks the pools that are taking, once, when it first sees a task: those with a free slot first,
then the full ones, the one the task's asker is next to before the rest, then in the order a hash
of the task's url and each pool's id gives, so each task has an order of its own. The pools then
take turns at the task, a second and a half each, round and round: the pool whose turn it is takes
it if it has a free slot. The turn of a pool that has said it is full for a second and a half, or
that is no longer heard, passes to the next. So one pool at a time may take a given task, and in a
burst every pool is in turn for its share of them. A pool that has served a queue for less than
two and a half seconds says it has no slots there, ranks nothing and takes nothing, and one that
stops says the same as its last word; when the pools taking change, what is not yet taken is
ranked anew. A task can still be started twice where a word about slots, or a run just taken, is
on its way as another pool decides: the later of the two runs then gives way to the earlier, which
goes on. A task never fails for want of a device: one that needs what no pool serving its queue
has waits.

## Asking for work

Everything an asker needs is in `src/task-client.js`, with the rules it applies in
`src/task-rules.js`; another package gets both from the plugin registry, as `tasks` below (see
Using it from another package). Each function takes a Repo that can reach the queue: in a page
the site's Repo, in Node one of your own.

- `run(repo, queueUrl, { importUrl, input, key, needs, near, atOnce, title })` asks and waits: it resolves to
  the result, and rejects with the error when the task fails or is cancelled. An optional fourth
  argument hears every change on the way.
- `ask(repo, queueUrl, ask)` lists a task and returns `{ key, taskUrl }` without waiting. Asking
  under a key whose task has not ended is asking once; a key whose task has ended is asked afresh.
  `needs` is a list of plain labels a pool must have every one of to take the task (`['unix']`,
  `['ollama']`, `['pool:<id>']` for one machine in particular, such as the one that ran an
  earlier task and holds what it left on its disk); until a pool that has them serves the queue,
  the task waits. `near` is the id of a pool the asker would rather it ran on (its own browser's,
  or the one that ran a predecessor): that pool takes it at once when it can, and the others hold
  back for it. Both are copied onto the queue's entry. `atOnce` is how many runs of this code one
  machine may have going on at once: 1 for code that loads something heavy, such as a model, so
  that a machine loads it once. The rest wait for one to end, or are taken by another machine, and
  a pool hands the next run of a code to the idle worker that last ran it, which still holds what
  it loaded. Left out, a machine runs as many as it has slots for. It is written on the task, not
  the entry. `title` is a few words a person can read, saying what this task does ("Count block 3
  of 10"): views show it in place of the code's name. It is written on the task (trimmed, at most
  200 characters; a blank one is left out), and no rule reads it. Like needs and `atOnce`, a task
  keeps the title it was first asked with.
- `watch(repo, queueUrl, key, onChange)` follows the key and calls `onChange` with its state
  (`waiting`, `running`, `stalled`, `stopping`, `succeeded`, `failed`, `cancelled`), progress,
  log lines, result and error. It returns how to stop watching.
- `cancel(repo, queueUrl, key)` stops the task under the key.
- `served(repo, queueUrl, onChange)` hears which pools serve the queue now, with what each has
  (one that began serving it less than two and a half seconds ago is not taking yet, and not
  listed); an empty list, or none that has what a task needs, means that task waits. With
  `{ local: false }` it hears only what reaches `repo` itself: in a tab that does not hold its
  browser's pool, through the site's Repo, that is nothing, since the pool's messages reach
  another tab only on the task system's own BroadcastChannel. Asking does not depend on it.
- `ownQueue(repo, element)` gives a page the url of its person's own queue, served by their
  browsers, making it the first time anything asks, with nothing pressed and nothing
  waited for on the network (see Serving a queue).

```js
const sum = await tasks.run(repo, queueUrl, {
  importUrl: tasks.inSamePackage(import.meta.url, 'dist/sum-task.js'),
  input: { numbers: [1, 2, 3] },
  key: `sum:${docUrl}`,
});
```

```js
const stop = tasks.watch(repo, queueUrl, key, (view) => {
  show(view.state, view.progress, view.logs.at(-1)?.message);
});
```

A secret a task needs (an API key) goes in its input under `keys`, which the package's views do
not show (they read `keys: (hidden)`, at any depth of the input). Everyone who can read the queue
can still read it, for good, so ask such work only of queues whose audience may have it.

## Writing a task

A task's code is a module whose default export is `async (input, ctx) => result` (`ctx` is also
`this`). The result is anything JSON can carry, up to 1 MB; more belongs in a document whose url
the task returns. `ctx` holds:

- `log(...)`: a line for the run's log, heard at once by watchers; the last 200 are kept.
- `progress(value)`: how far along it is, heard by watchers, not kept. Views understand three
  shapes: a fraction done, from 0 to 1 (`ctx.progress(0.3)`); a sentence saying what it is doing
  (`ctx.progress('Sampling scenario 40')`); or both, `{ fraction, says }` (either may be left
  out), or as steps, `{ step: 3, of: 10 }`, which is the fraction 0.3 and the sentence "3 of 10"
  unless it says one. A view shows the sentence, and a bar for the fraction. `progressParts(value)`
  (`src/progress.js`, in the client) reads any reported value as `{ fraction?, says? }`, leaving
  out what it cannot read, so a view need not know the shapes.
- `progressReports`: `true`, from the Tasks whose views read `{ fraction, says }` and steps. An
  older Tasks has none, and shows anything but a number as text, so code that may still be run
  by one reports only the fraction (or only the sentence) where this is missing.
- `signal`: aborted when the run must stop, with `signal.reason` `'cancelled'` (someone stopped
  the task), `'yielded'` (another run has the task, or has ended it) or `'stopping'` (the
  machine's pool is shutting down, and the task will be taken again). Code holding something
  outside its worker (a child process, a file lock) lets go of it here.
- `settled`: a promise that resolves once the pool has held the run for a beat (two seconds from
  when its taking was saved) and nothing stops it. Code awaits it before doing what cannot be
  undone (a payment, a message sent to someone). An earlier run (one before it in `runs`) makes
  this run yield instead of settling when its record, or its pool's word that it goes on, reaches
  this pool within that beat: an earlier open run counts as heard from first sight, and a pool
  says each of its runs every beat. That is so for an earlier run taken before this one by a pool
  heard within a beat, and for one taken at about the same moment (before its pool had this run's
  record) by a pool whose round trip to this one is under a beat. It resolves at most once, and
  never once `signal` has aborted: then it rejects with "the run stopped before it settled
  (<reason>)". It is not exclusivity: an earlier run heard later than that (its pool cut off for
  longer than the beat, or taken a moment after this one by a pool whose round trip to this one
  is longer than the beat) makes this run yield only after it settled, with what it did already
  done. Code that never awaits it is not held up by it.
- `repo`: the worker's own Repo, which reaches documents through its host's, the task's among them. Its `find` waits for a
  document made elsewhere a moment ago (asking again for about half a minute, as `findWhenThere`
  in `task-client.js` does), so an input the asker has just made is found, not refused; a url it
  cannot read, or a `signal` passed to `find` aborting, ends the asking at once. The run's
  ending is said as soon as the code returns (or throws); what it wrote the Repo saves and sends
  in its own time.
- `taskUrl`, `key`, and `run`, this run's id.

In a browser's pool, a task's code may import relative paths and URLs, and every name in the
page's import map. On the site that includes `@automerge/automerge`, `@automerge/automerge-repo`
and their `/slim` builds (all mapped to the slim builds, the same modules the run worker's Repo
uses), and Patchwork's other externals. (The Node host, in the second change, allows the same
Automerge names, so code that imports Automerge by bare name runs unchanged on either.)

**A pool has the plugin registry.** A pool is a headless Patchwork: the same documents, the same
installed packages, the same plugin registry, and no DOM. So a task's code asks the registry as
page code does, and nothing is added to `ctx` for it:

```js
import { getRegistry } from '@inkandswitch/patchwork-plugins';

export default async (input, ctx) => {
  const { module } = await getRegistry('patchwork:library').loadWhenReady('some-library');
  return module.doSomething(input);
};
```

`loadWhenReady` waits until the plugin is registered, for as long as the run does where the pool
has no such package. `load` answers at once, with `undefined` for a plugin the registry does not
have, and also for a load that is under way when its package moves to a new version (core's
registry drops it); asked again, it gives the new version. A module the code already has stays the
version it was.

A pool's workers find out nothing themselves. In a browser, the tab that runs the pool sends its
pool's worker its own registry, which core filled, as the pool starts and whenever any registry
changes (registry types made later too); the pool's worker hands it to each run worker, in its
settings as it starts and again on each change. What crosses is a snapshot: each installed
plugin's description and its package URL, an HTTP(S) URL or an Automerge URL pinned to heads
(`src/registry-snapshot.ts`). A run worker's registry is made to agree with the latest snapshot
before any task's code is imported, and each plugin's `load()` imports its package in that worker
with the same loader the page uses. A plugin whose code needs the DOM is listed like any other,
and fails only when something in a pool loads it; a lookup by id gives whichever package
registered that id, in the version the pool has installed. A pool is the tasks package, so every
run worker registers the task client (`tasks-next`, see Using it from another package) in its own
registry as it starts, from its own build, before any task's code is imported; an installed one
replaces it like any other registration, and where that one goes, the pool's own comes back.

What must not happen twice guards itself. A run's id is in the task's `runs` before its code is
called, after every earlier run, so code can look there (and write its run's id beside its
effects) to know whether it is the second to try. `earlier(task, runId)` in `task-runs.js` reads
this for a long run kept in a document of its own. `src/tasks/wait.ts` is a small task to copy;
the build puts it at `dist/tasks/wait.js` (`WAIT_TASK_PATH`), a way to try a queue out without
writing any code.

A task that writes into a document over time first puts a value of its own there, naming its
run (`ctx.run`), in one assignment, and from then on writes only inside that value, checking in
each change that the value there still names its run. Two runs' values put in one place merge to
one of them, whole, the same everywhere, and the other's writes stay in the value that lost; so a
run taken over while cut off from the sync server, which goes on writing, cannot mix its writes
with those of the run that replaced it.

## Having work done from a page

A tool in a page needs three functions of the client (`tasks`, from the registry), each handed the
site's Repo. They ask the person's own queue; given `{ queue }` as an option, each asks that queue
in its place (see Sharing work, below):

- `doWork(repo, { importUrl, input, key, needs, title }, { onProgress, signal })` has the work done by
  asking the person's own queue: `ownQueue` gives it, making it if they have none, and the page
  is put in its browser's pool if nothing has put it there (`joinPool`: it appends the package's
  background component, `task-pool-next`, inside the frame's tool-storage provider). The task is
  asked as `run` asks it, near this browser's pool, at once: nothing listens for pools first, and
  work that no pool serving the queue can take yet waits there. It resolves to what the code
  returned, rejects with what it threw, `onProgress` hears every change of the task, and aborting
  `signal` stops it. It never imports the code itself. Code that can travel (a file in a package
  kept in automerge, or a `data:` URL) may run on any of the person's machines that serves the
  queue; any other url (a dev server's `http://localhost`, a `file:` url) is asked with the need
  `pool:<this browser's pool id>`, so that only this browser's pool takes it (where no pool has
  started here yet, the page makes the id under the key the pool's host keeps it under, once the
  queue is had, and the host keeps it). Where no queue can be had, it rejects, having asked and
  run nothing and kept no pool id, with one
  sentence saying why: no account open ("Task queues can only be kept from a Patchwork page with
  your account open."), nowhere to keep the list of queues ("This page has nowhere to keep your
  task queues, so nothing was changed."), or that list not on this device within about half a
  minute ("The list of your task queues could not be found, so nothing was changed."); and code
  that cannot travel is refused where this browser can keep no pool id. `poolHere()` says whether
  this page takes part in its browser's pool (the tasks package has put a pool host in it), so
  that a tool can say why work waits: where it is false, the tasks package is not installed in
  this browser, and the work waits for the person's other machines. `poolIdHere()` is this
  browser's pool id, for a view that marks this browser's pool among those serving a queue: null
  before any pool has started here, and wherever there is no browser to have one (Node, a
  worker). It only reads, and never throws.
- `watchWork(repo, key, onChange)` follows the work under the key on the person's queues (own),
  so that a page opened later, or another tab, shows work already
  going on instead of offering it again. It follows them as they change, makes nothing, and
  always says something within ten seconds: `missing` means no work under this key is known on a
  queue of theirs (no queue, nothing under the key, or own's document not had yet, which it goes
  on looking for). It returns how to stop following.
- `stopWork(repo, key)` stops the work under the key on own, if this page's Repo holds its
  document; false when there is none.

```js
const key = `fetch:${docUrl}`;
const unfollow = tasks.watchWork(repo, key, (view) => show(view.state, view.progress));

const stop = new AbortController();
const tiles = await tasks.doWork(
  repo,
  { importUrl: tasks.inSamePackage(import.meta.url, 'dist/fetch-task.js'), input: { area }, key },
  { onProgress: (view) => show(view.state, view.progress), signal: stop.signal },
);

// Cancel: this page's own work by its signal, work seen on the queue by its key
stop.abort();
await tasks.stopWork(repo, key);
```

So the work goes on when the asking page closes, as long as another tab of this browser, or
another machine serving the queue, is there to do it (closing the tab that runs the pool
interrupts its runs, and whichever pool comes next starts them again), is done once however many
pages ask under one key, a stop ends it for good, and every page of theirs, in any tab or on any
machine, sees it (`watchWork`) and can stop it (`stopWork`). A tab that does not hold its
browser's pool asks through its own site Repo all the same: what it writes reaches the tab that
holds the pool through the database and heads channel the site's Repos share, and the pool's
writes come back the same way.

## Serving a queue in a browser

Install the package through module settings (`pnpm build`, then `pnpm push` and `pnpm register`).
A page takes part in its browser's pool through the package's component `task-pool-next`
(`src/pool-starter.ts`), which draws nothing and is tagged `background`. A frame mounts every
`patchwork:component` tagged `background` once, inside its providers (so such a component can ask
for tool storage), with no chrome, for as long as the frame lives, naming no package. The tiling
frame does; threepane does with patchwork-base's `threepane-background-and-tray` change. Mounted,
the component starts the page's pool host (one per page, however many mount it); let go, the last
one lets the pool go (it takes nothing new, its runs end, and the lock passes on). Of the tabs
taking part, the one that holds the Web Lock `patchwork-tasks-pool` runs the pool, in a worker that
runs tasks in run workers it can end, and the others wait to take over. That tab pipes the site's
Repo to the pool's worker and to each run worker (see Offline and partition). A browser's pool has
`browser` and `pool:<its id>`, so a task that needs anything else is left for a machine that has
it. A frame that mounts no background components takes part once a page in it asks for work:
`doWork` mounts the component itself (`joinPool`), and where the tasks package is not installed
that mounts nothing, and the work waits on the queue for the person's other machines.

Which queues it serves is kept in the account's tool storage for this package
(`account.toolStorage['tasks-next']`, a document Patchwork's frame makes the first time it is
needed). Its root is the list: each served queue is a key of its own, the queue's url, holding
`true`; and `own` names one's own queue, which is served too. With nothing to make before writing,
changes made at once on devices that have not synced all keep: two joins both stand. `servedOf`,
`ownQueueOf`, `setServed` and `ownQueue` in `src/task-client.js` are the only code that knows this.
A tool serves a queue with `joinQueue(repo, queueUrl)` and stops with `leaveQueue(repo, queueUrl)`.

**Sharing work.** Whoever serves a queue runs the code its tasks name, so serving someone else's
queue is a person's choice, and there are two ways to make it. To join it is to serve it from every
browser of theirs, from then on: it is written in their account. To lend to it is to serve it from
this browser for as long as a page there says so: `lend(queueUrl)` returns how to stop, and stops by
itself when its page goes. The page holds a shared Web Lock named for the queue, which the tab that
runs the pool reads (and looks for again every lapse, since a closed tab says nothing), so it works
from any tab, writes nothing to any document, and leaves the person's other browsers alone. This is
for work that the people who have one document open want done together: the document keeps a queue's
url (`makeQueueFor(repo, docUrl)` makes one, which nothing serves until someone does), each page
asks that queue (`doWork(repo, request, { queue })`, with `watchWork` and `stopWork` given the same
option) and lends while it is shown, once its person has said yes. Whichever pool has a free slot
takes the next piece, so nothing is divided among people ahead of time, and a key that is the same
for everyone makes a piece asked by five pages run once.

A queue made for a document says so: `for` is that document's automerge url. `makeQueueFor` writes
it and no title, so that the queue keeps no name the document's next rename would leave behind;
`makeQueue(repo, title, { for: docUrl })` writes it beside a title (and leaves it out when it is not
a document's url), for a tool that must work with a Tasks package from before `makeQueueFor`. It is
advice for people, which no rule reads: views name such a queue by its document as it is titled now,
and not by any title it was made with. Where only the queue can be read (Patchwork's own title bar,
which asks the queue's datatype), one with no title is a task queue. `queueFor(queueDoc)` reads it
(null where a queue names none). A queue made before queues could say it is told with
`markQueueFor(repo, queueUrl, docUrl)`, which finds the queue and writes `for` only if it names no
document yet; it rejects, writing nothing, for a `docUrl` that is not a document's url. A tool that
keeps a queue's url in its document calls it once it has the queue, and harms nothing by calling it
again.

`doWork` and `run` also take `until`, a signal that stops the waiting and nothing else: the task
goes on, and can be followed again under its key.

**Being a good guest.** A browser that serves a queue is lending someone's computer, and whoever
is sitting at it comes first. Each browser has a mode, kept in that browser alone (localStorage; a
computer's manners are its own, not the account's): *never* takes none, for a machine that should
sit out; *always* takes tasks whenever there are any, and is what a browser does until told
otherwise; *when I'm not busy* pauses for 30 seconds after any typing, clicking or scrolling in a
Patchwork tab and, in Chrome and Edge, while the CPU is under serious load (read only while a
Patchwork tab has focus); *only when I'm away* waits until the browser says the person has left the
computer alone for a minute or locked the screen (Idle Detection: Chrome and Edge, with the
person's permission). Every tab that takes part in the pool says what it sees
(`src/browser/host-activity.ts`), and the pool's worker decides once a second
(`src/browser/availability-watch.ts`, by `src/availability.ts`). A pool that is paused says it has
no slots, as one still listening does, so no other pool holds back for it and work goes to
machines that are taking; the runs it has go on to their end. It cannot tell that its person is
busy in another app: only the last mode covers that. (The queue browser, in the second change, is
where a person picks the mode.)

**What a machine has.** A task's `needs` are labels, and a pool takes it only if it has every
one. Each of a person's machines is a pool of its own, so this is also how work is kept to the
right one of their own machines. A browser's pool has, by itself: `browser`; `pool:<its id>`, for
work that must run on that machine in particular; its memory, as `ram:<gigabytes>` for every size
up to its own (so `needs: ['ram:16']` runs on a machine with 32; a browser says a rounded amount
with a ceiling, 16 in Chrome, and nothing in Safari or Firefox); and, above the first, the number
of its rules (below). The rest its person gives it, for what only they know (that it is near a
database, has a GPU, has a program installed), kept in that browser alone. The labels a pool gives
itself cannot be given by hand, so no machine claims to be another. Labels are what a machine
says of itself: they send work to the right place, and they protect nothing. Data a machine must
not see has to be kept from it by what gives out documents. A browser that should take no tasks
at all, whatever the account's other browsers serve, is set to *never* (see Being a good guest).

**Whose machine.** A pool says whose it is with everything else it says of itself: the url of
that person's contact document, which a browser's pool reads from the account open in the page.
`served()` gives it as `contact`. It is for people; no rule reads it.

**Builds that differ.** People load new builds at different times, so tabs of one browser, and
machines serving one queue, run different builds as a matter of course. Most builds change nothing
another could misread, and work together with nothing said.

- *In one browser* the tab that holds the pool's lock runs the build it loaded. A tab that wants
  the pool says so with a shared Web Lock named for its build, and a tab stands aside while a tab
  of a newer build wants the pool: a pool it runs finishes its runs, takes nothing new and lets
  the lock go. When no newer tab wants the pool any more (it was closed, it serves nothing, its
  pool will not start) the older one takes the pool again. Nothing has to be reloaded for the
  browser to have a pool; a reloaded tab has the newer build.
- *Between machines* there is one number, `RULES` in `src/task-rules.js`, raised only by a build
  that changes what is written, or what a record means, in a way a build without the change would
  get wrong. A task asked under rules above the first needs a pool that has them, by `needs`
  (`rules:2`; a pool has every number up to its own), so a pool on older rules leaves it and it
  waits. And each pool says its number as it says it serves: a pool that hears one on newer rules
  serving a queue takes nothing from that queue while it does, and says no slots there. The pool
  on the newer rules carries on. The number is 1 today.

What a task's own code needs of a machine (a version of a library, a program) is said the same
way, as a label the task needs and the machine was said to have.

**One's own queue.** A person always has one: whatever first needs it makes it (a page asking for
work, the background component as it mounts), and nobody presses anything. When the storage
document names no `own`, `ownQueue` makes the queue and writes `own` and the queue's url key
(serving it) in one change; nothing rewrites `own` after. Making waits on nothing: it writes in the
page's Repo and is done, with no network too. Several things in one page asking at once share one
making, and a making's change reads `own` again before it writes. When the storage document names
an `own` whose document this Repo does not have yet (made on another device, not yet arrived),
`ownQueue` waits for the document, up to about half a minute, and makes nothing. The tool storage
comes from the frame's tool-storage provider (`patchwork-tool-storage-provider`, which threepane
and the tiling frame mount), asked from the element that asks, or else from the first such
provider in the page: where none answers within five seconds, nothing is written, and `doWork`
says "This page has nowhere to keep your task queues, so nothing was changed."

One gap is accepted. Two first uses that have not met (two devices or tabs, offline from each
other) each make a storage document, or each make an own queue; one wins on every replica, and what
was written into the other is not seen. This is an open problem for the Automerge team (the
write-up "Concurrent First Creation"); nothing here repairs it.

## Offline and partition

A browser's pool and its run workers start with nothing fetched from the network. Their code, and
es-module-shims, through which they resolve a task's bare imports by the page's import map, are
files of this package (the shim is a dependency, built in beside the workers); the Repo's modules
and wasm they load are the ones the page's import map names and its origin serves, the same files
the page itself loads. A sync server that cannot be reached holds nothing up: the Repos go on
trying, and work from what this browser keeps.

**The pipe** (`src/pipe.ts`). Every worker, pool worker or run worker, reaches documents only
through a pipe to its host's Repo: its Repo has no storage and no socket, and the pipe is its one
network adapter. Only the host's Repo has storage and a network: in a browser, the site's Repo in
the tab that runs the pool. The host joins its Repo to the pool's worker, and to each run worker,
by a MessageChannel each: its end is the MessageChannel network adapter of the site's import map,
added to the host's Repo as core adds its public reader, and the other is the worker Repo's. A pool
is started only from a site Repo, so a browser pool always has its pipe. A job goes to its run
worker with the task's document as the pool has it saved (null where the pool cannot export it,
and the worker then finds it through its pipe), and the worker imports it before the code runs. A
run worker's pipe is taken out when that run worker ends, and every pipe of a pool when its worker
ends. The host's Repo offers a worker's Repo none of its documents (its share setting `announce`
is false for a peer whose id starts with `task-worker-`; by default a new peer is sent every
document the Repo has open), and gives it what it asks for, as the Repo's own access rule says.

**The pipe reaches into the page's Repo.** To do that, `src/pipe.ts` changes the page Repo's own
objects in place: it adds a network adapter to `repo.networkSubsystem`, and it wraps
`repo.shareConfig.announce` (the object the Repo's synchronizer holds) so that a worker's peer is
offered nothing. Nothing in Patchwork's sync layer gives a package a way for its workers to reach
documents, so this leans on the Repo's internals, as core's public reader does. How a worker
should get access to documents is an open question for Patchwork's sync layer; when it has an
answer, `pipe.ts` is the one file that changes.

| On one device with no network | |
|---|---|
| Making your own queue; the pool starting | works: making writes in the page's Repo and waits on nothing, and the pool starts and serves it |
| A tool's work (`doWork`), run by this browser's pool, its progress and result | works: asked of the person's own queue through the site's Repo and run by this browser's pool, from the tab that runs the pool (by the pipe) and from any other tab of the browser (its site Repo shares a database and a heads channel with that tab's; the pool's messages reach it on the task system's own BroadcastChannel, not through its site Repo) |
| What a pool-run task writes into a document the page has open | reaches the site's Repo in the tab that runs the pool over the pipe, within milliseconds of the run's ending; the site's other tabs have it as they have that tab's own changes. A page reloaded before its Repo saved it, or closed before its Repo sent it, is the Repo's to answer |
| Work that needs a device this browser is not (`needs: ['node']`, another browser's `pool:` id) | waits in the queue until one of the person's machines that has it can be reached; where this browser does not have the list of the person's queues (the account names a storage document that has not arrived), `doWork` looks for it as `findWhenThere` does, about half a minute, and then rejects with "The list of your task queues could not be found, so nothing was changed.", having asked nothing |
| Getting the task client | works: a lookup in the realm's own registry (a page's, a run worker's); a pool always has its own build's. Where the tasks package is not installed in this browser, a tool that asks finds none, says so in a sentence of its own, does nothing else, and carries on when the package arrives |
| Stopping work | works for work in this browser, from any of its tabs: `stopWork`, or a tool's signal, writes a stop the pool reads |
| Task code asking the pool's plugin registry | works: the page's registry reaches the pool's workers by local messages only, and a plugin's package loads from what this browser keeps. Waits: a package this device has never had is missing from the registry until it arrives. Breaks: a plugin whose package imports another package's files that this device has never had fails to load, as it does on the page |

| When a partition heals | |
|---|---|
| Two devices each made a queue | one becomes own everywhere (Automerge's winner among the pointer writes); both stay served, so what either lists runs |
| A task was listed on both for a while | one list of runs; a second run yields when it hears the first |
| A run finished while cut off | its record and what it wrote arrive; if another machine took the task meanwhile, its run, still going, gives way once it has the finished run's record, whichever of the two is first in the list, and what it wrote meanwhile is the task code's to guard (as before) |
| Two devices each had the storage document made | the account keeps one, and what the other lists is not seen (see One's own queue) |

The unit tests show these: real Repos joined by the pipe, with nothing offered and what is asked
and written crossing (`pipe.test.ts`); two replicas that each made a queue apart agree on own when
they meet, and both queues stay served; a replica that sees a pointer to a queue it does not have
waits for it and makes none; a run that finished while its pool was cut off arrives with what it
wrote, and a run another pool took meanwhile gives way to it (`task-client.test.ts`,
`pool.test.ts`). They merge the documents by hand: a partition healed through a real sync server,
and a cold start whose storage is slow, are not shown by them.

## Using it from another package

A package never imports this one and carries no copy of its files: it asks the plugin registry
for the library `tasks-next` (type `patchwork:library`; `TASKS_LIBRARY` in `src/ids.ts`). Its
module, `src/client.js`, is everything `src/task-client.js`, `src/task-rules.js`,
`src/task-advice.js`, `src/messages.js`, `src/task-runs.js` and `src/progress.js` export, and
`poolIdHere()`. The lookup is in the realm's own registry and crosses no network. It is not pinned: it
gives whichever package registered `tasks-next`, in the version installed where the code runs.

A tool in a page gets the module as it mounts and keeps it until it closes. Where the tasks
package is not installed in this browser, it says so in one sentence of its own and does nothing
else until `loadWhenReady` resolves, when the package arrives:

```js
const libraries = getRegistry('patchwork:library');
if (!libraries.has('tasks-next')) element.textContent = 'This needs the Tasks package, which is not installed here.';
let open = true;
libraries.loadWhenReady('tasks-next').then(({ module: tasks }) => open && showFetch(tasks)); // tasks.doWork(element.repo, …)
return () => (open = false);
```

Task code gets it when it runs. Every pool has it: the installed package's where the pool has one
(in a browser the page's), otherwise the build of the pool that runs the code. Nothing is added to
`ctx`:

```js
export default async (input, ctx) => {
  const { module: tasks } = await getRegistry('patchwork:library').loadWhenReady('tasks-next');
  return fetchTiles((await tasks.findWhenThere(ctx.repo, input.area)).doc());
};
```

## The rules, and what is not here

Read in this order. `src/task-rules.js` is what the system means: its header is the contract
(what is written, what is read, when a pool takes, stops or gives way, and what ends a task), and
its functions the only place the rules are written down. `src/task-advice.js` is how pools that
may take the same task try not to (ranking and turns): no rule, and nothing in a document reads
differently with or without it. `src/messages.js` is how machines hear of each other between
documents. Everything else applies these.

What is deliberately not here yet: confining a task's code (an opaque-origin worker in a
browser), a fresh worker for every run (a worker is reused after a run that ended by itself, so
code one task leaves running shares a thread with the next), queues one only asks of and does not
serve, and deciding what a worker may be given: the pipe carries what the site's Repo shares with
any peer, and what a worker may have is for the Repo and keyhive to decide (see The pipe, above).

## Tests

`pnpm test` runs the unit tests (rules, client, pool, workers), and `pnpm typecheck` checks the
types of everything in `src/`, the JavaScript files included (`tsc`, as `tsconfig.json` says).
