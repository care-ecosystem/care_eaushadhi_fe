import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import * as React from "react";

import {
  fieldTriggerLayout,
  fieldTriggerSurface,
  triggerFocus,
} from "@/components/ui/field-trigger-styles";
import {
  isMenuSelectionCanceled,
  menuFinalFocus,
  menuSelectionHandler,
  menuTriggerNativeButton,
  resolveMenuChild,
} from "@/components/ui/menu-compat";
import { cn } from "@/lib/utils";

type RenderProp =
  | React.ReactElement
  | ((props: unknown, state: unknown) => React.ReactElement)
  | undefined;

function resolveAsChild(
  asChild: boolean | undefined,
  children: React.ReactNode,
  render: RenderProp,
  className?: string,
): { render: RenderProp; children: React.ReactNode } {
  if (asChild && React.isValidElement(children)) {
    const child = children as React.ReactElement<{
      children?: React.ReactNode;
      className?: string;
      [key: string]: unknown;
    }>;
    const {
      children: extractedChildren,
      className: childClassName,
      ...restProps
    } = child.props;
    return {
      render: React.createElement(child.type as React.ElementType, {
        ...restProps,
        className: cn(childClassName, className),
      }),
      children: extractedChildren,
    };
  }
  return { render, children };
}

function DropdownMenu({ onOpenChange, ...props }: MenuPrimitive.Root.Props) {
  return (
    <MenuPrimitive.Root
      data-slot="dropdown-menu"
      {...props}
      onOpenChange={(open, details) => {
        if (!open && isMenuSelectionCanceled(details)) return;
        onOpenChange?.(open, details);
      }}
    />
  );
}


function DropdownMenuTrigger({
  appearance = "unstyled",
  asChild,
  nativeButton,
  render,
  children,
  className,
  ...props
}: Omit<MenuPrimitive.Trigger.Props, "render" | "className"> & {
  appearance?: "unstyled" | "field" | "icon";
  asChild?: boolean;
  render?: RenderProp;
  className?: string;
}) {
  const usesChild = asChild && React.isValidElement(children);
  const resolved = resolveAsChild(usesChild, children, render, className);
  const triggerClassName =
    resolved.render || appearance === "unstyled"
      ? className
      : cn(
          "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-sm transition-colors [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
          appearance === "icon"
            ? "size-9 text-muted-foreground outline-0 hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 aria-expanded:bg-muted aria-expanded:text-foreground"
            : cn(fieldTriggerLayout, fieldTriggerSurface, triggerFocus),
          className,
        );
  return (
    <MenuPrimitive.Trigger
      data-slot="dropdown-menu-trigger"
      nativeButton={nativeButton ?? menuTriggerNativeButton(resolved.render)}
      render={resolved.render}
      className={usesChild ? undefined : triggerClassName}
      {...props}
    >
      {resolved.children}
    </MenuPrimitive.Trigger>
  );
}

function DropdownMenuContent({
  className,
  onCloseAutoFocus,
  finalFocus,
  collisionPadding,
  collisionAvoidance,
  avoidCollisions = true,
  align = "start",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 4,
  ...props
}: MenuPrimitive.Popup.Props &
  Pick<
    MenuPrimitive.Positioner.Props,
    | "align"
    | "alignOffset"
    | "side"
    | "sideOffset"
    | "collisionPadding"
    | "collisionAvoidance"
  > & {
    onCloseAutoFocus?: (event: Event) => void;
    avoidCollisions?: boolean;
  }) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        className="isolate z-50 outline-none"
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        collisionAvoidance={
          avoidCollisions
            ? collisionAvoidance
            : { side: "none", align: "none", fallbackAxisSide: "none" }
        }
      >
        <MenuPrimitive.Popup
          finalFocus={
            onCloseAutoFocus ? menuFinalFocus(onCloseAutoFocus) : finalFocus
          }
          data-slot="dropdown-menu-content"
          className={cn(
            "data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-[0.97] data-open:zoom-in-[0.97] ring-foreground/10 bg-popover text-popover-foreground z-50 max-h-(--available-height) w-max max-w-(--available-width) min-w-32 origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-md p-1 shadow-md ring-1 duration-100 outline-none [animation-timing-function:cubic-bezier(0.23,1,0.32,1)] data-closed:overflow-hidden data-closed:duration-75 data-closed:[animation-timing-function:ease-in]",
            className,
          )}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}


function DropdownMenuItem({
  className,
  onSelect,
  onClick,
  asChild,
  nativeButton,
  children,
  render,
  inset,
  variant = "default",
  ...props
}: Omit<MenuPrimitive.Item.Props, "onSelect"> & {
  onSelect?: (event: Event) => void;
  asChild?: boolean;
  inset?: boolean;
  variant?: "default" | "destructive";
}) {
  const resolved = resolveMenuChild(asChild, children, render);
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(
        "focus:bg-accent focus:text-accent-foreground data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 dark:data-[variant=destructive]:focus:bg-destructive/20 data-[variant=destructive]:focus:text-destructive data-[variant=destructive]:*:[svg]:text-destructive group/dropdown-menu-item relative flex min-h-11 cursor-default items-center gap-2 rounded-sm px-2.5 py-1.5 text-sm outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 data-inset:pl-8 md:min-h-10 md:px-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      nativeButton={nativeButton ?? menuTriggerNativeButton(resolved.render)}
      render={resolved.render}
      children={resolved.children}
      {...props}
      onClick={menuSelectionHandler(onSelect, onClick)}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
};
