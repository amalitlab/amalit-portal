import { mount, unmount } from 'svelte';
import ProjectTable from '$lib/components/team-metrics/ProjectTable.svelte';
export function mountProjectTable(target: HTMLElement, items: unknown) {
  const component = mount(ProjectTable, { target, props: { items: items as never, appId: 'app1' } });
  return () => unmount(component);
}
