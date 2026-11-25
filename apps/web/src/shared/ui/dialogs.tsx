import * as Dialog from "@radix-ui/react-dialog";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

export function Drawer({
  open,
  onOpenChange,
  trigger,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-20 bg-[#20151b80]" />
        <Dialog.Content
          className="fixed inset-y-0 left-0 z-[21] flex w-[min(290px,88vw)] flex-col gap-[18px] overflow-y-auto bg-card p-5 text-foreground"
          aria-describedby={undefined}
        >
          <div className="flex items-center justify-between gap-3 text-xl font-[650]">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Закрити меню">
              <X size={20} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function ConfirmAction({
  trigger,
  title,
  description,
  action,
  onConfirm,
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  action: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger asChild>{trigger}</AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-20 bg-[#20151b80]" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-[21] w-[min(90vw,440px)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--corner)] bg-card p-[26px] text-foreground">
          <AlertDialog.Title className="text-xl font-[650]">
            {title}
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-3 mb-5 text-muted-foreground">
            {description}
          </AlertDialog.Description>
          <div className="button-row">
            <AlertDialog.Cancel className="btn secondary">
              Скасувати
            </AlertDialog.Cancel>
            <AlertDialog.Action className="btn" onClick={onConfirm}>
              {action}
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
