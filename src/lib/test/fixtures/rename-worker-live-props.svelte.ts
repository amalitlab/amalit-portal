/**
 * portal#3385: props for RenameWorker whose `worker` can change under a mounted dialog, as
 * `await update()` does after a successful rename. A plain props object is not reactive; this one
 * reads through `$state`.
 */
export function liveWorkerProps(initial: { name: string; urn: string | null }, workerKey: string) {
  const state = $state({ worker: initial });
  return {
    props: { get worker() { return state.worker; }, workerKey } as { worker: { name: string; urn: string | null }; workerKey: string },
    setName(name: string) { state.worker = { ...state.worker, name }; },
  };
}
