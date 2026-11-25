import { Badge } from "./controls";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function PlannedModule({
  title,
  icon: Icon,
  heading,
  children,
}: {
  title: string;
  icon: LucideIcon;
  heading: string;
  children: ReactNode;
}) {
  return (
    <>
      <div className="page-heading">
        <h1>{title}</h1>
        <Badge>Заплановано</Badge>
      </div>
      <div className="empty panel">
        <span className="module-icon">
          <Icon size={25} />
        </span>
        <h2>{heading}</h2>
        {children}
      </div>
    </>
  );
}
