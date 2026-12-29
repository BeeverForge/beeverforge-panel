// The way back to the page that opened the panel (#365), in this tab: it is where the person came from, not another
// page to look at beside this one. The address was checked where it was read (`deploymentOf`).
import type { Deployment } from "../api/deployment";
import { Icon } from "../ui/Icon";

export function BackLink({ back, className }: { back: NonNullable<Deployment["back"]>; className?: string }) {
  return (
    <a className={className} href={back.href} title={`Back to ${back.host}`}>
      <Icon name="arrowLeft" size={15} />
      <span>Back</span>
    </a>
  );
}
