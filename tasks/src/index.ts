import { Plugin } from '@inkandswitch/patchwork-plugins';
import { POOL_COMPONENT_ID, QUEUE_DATATYPE_ID, TASKS_LIBRARY } from './ids';

export const plugins: Plugin<any>[] = [
  {
    type: 'patchwork:datatype',
    id: QUEUE_DATATYPE_ID,
    name: 'Task Queue (experimental)',
    icon: 'CirclePlus',
    // Not listed in New Document yet: nothing in this change opens a queue.
    // The queue browser, in the next change, lists it.
    unlisted: true,
    load: async () => (await import('./datatype')).TaskQueueDatatype
  },
  {
    // What puts this page in the browser's pool. `background`: it shows
    // nothing, and a frame mounts it once, inside its providers, for as long
    // as the frame lives (see pool-starter.ts).
    type: 'patchwork:component',
    id: POOL_COMPONENT_ID,
    name: 'Task pool (experimental)',
    icon: 'Cpu',
    tags: ['background'],
    load: async () => (await import('./pool-starter')).PoolStarter,
  },
  // the client, for every other package (ids.ts)
  TASKS_LIBRARY,
];
