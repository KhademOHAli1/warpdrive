"use client";
import { ChevronDown, Plus } from "lucide-react";
import Link from "next/link";
import type React from "react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAppTranslations } from "@/features/i18n/LocaleProvider";
import { AddLeadModal } from "../AddLeadModal";

export interface AddLeadButtonProps {
  baseCurrency?: string;
  // Whether the actor holds data.import; gates the "Import leads" link so it is not a
  // dead-end to the denial page (mirrors SettingsNav hiding the import entry).
  canImport: boolean;
  onCreated: () => void;
}

// The split menu exposes import alongside creation when the actor can import.
export function AddLeadButton({
  baseCurrency,
  canImport,
  onCreated,
}: AddLeadButtonProps): React.ReactNode {
  const tLeads = useAppTranslations("leads");

  const [open, setOpen] = useState(false);

  return (
    <>
      <div className="inline-flex shrink-0">
        <Button
          onClick={() => setOpen(true)}
          static
          className="relative rounded-e-none px-3 focus-visible:z-10 max-sm:h-11"
        >
          <Plus aria-hidden="true" className="size-4" />
          {tLeads("addLead")}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={tLeads("addLeadOptions")}
            className="relative inline-flex min-w-8 items-center justify-center rounded-e-md border-s border-action-foreground/20 bg-action text-action-foreground transition-opacity hover:opacity-90 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-sm:min-w-11 motion-reduce:transition-none"
          >
            <ChevronDown aria-hidden="true" className="h-4 w-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-40">
            <DropdownMenuItem onSelect={() => setOpen(true)}>{tLeads("newLead")}</DropdownMenuItem>
            {canImport && (
              <DropdownMenuItem asChild>
                <Link href="/settings/import/new">{tLeads("importLeads")}</Link>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {open && (
        <AddLeadModal
          baseCurrency={baseCurrency}
          onClose={() => setOpen(false)}
          onCreated={() => {
            onCreated();
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
