import { useState, useEffect, useMemo } from "react";
import { X } from "lucide-react";
import { useAppNavigate } from "@/hooks/useAppNavigate";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Card, CardContent } from "@/components/ui/card";
import { Kbd } from "@/components/ui/kbd";
import {
  fieldTriggerLayout,
  fieldTriggerSurface,
  triggerFocus,
} from "@/components/ui/field-trigger-styles";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { request } from "@/apis/query";
import { HttpMethod } from "@/apis/types";
import { useTranslation } from "react-i18next";
import { I18NNAMESPACE } from "@/lib/contants";
import { cn } from "@/lib/utils";

const STATUS_BADGE_VARIANTS: Record<string, BadgeVariant> = {
  draft: "secondary",
  pending: "yellow",
  completed: "green",
  abandoned: "destructive",
  entered_in_error: "destructive",
};

interface Props {
  facilityId: string;
  locationId: string;
  deliveryOrderId: string;
}

interface DeliveryOrder {
  id: string;
  name: string;
  note: string | null;
  status: string;
  supplier?: { id: string; name: string } | null;
  destination: { id: string; name: string };
  origin?: { id: string; name: string } | null;
  extensions?: Record<string, unknown>;
}

export default function EAusdhadhiDeliveryEdit({
  facilityId,
  locationId,
  deliveryOrderId,
}: Props) {
  const navigate = useAppNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const { t } = useTranslation(I18NNAMESPACE);

  const inwardRecordId = useMemo(() => {
    if (typeof window !== "undefined") {
      const searchParams = new URLSearchParams(window.location.search);
      return searchParams.get("inward_record_id") || undefined;
    }
    return undefined;
  }, []);

  const returnPath = `/facility/${facilityId}/locations/${locationId}/eaushadhi/delivery/${deliveryOrderId}?inward_record_id=${inwardRecordId}`;

  const { data: existingOrder, isFetching } = useQuery({
    queryKey: ["deliveryOrder", deliveryOrderId],
    queryFn: () =>
      request<DeliveryOrder>(
        `/api/v1/facility/${facilityId}/order/delivery/${deliveryOrderId}/`,
        HttpMethod.GET,
      ),
  });

  useEffect(() => {
    if (existingOrder) {
      setName(existingOrder.name ?? "");
      setNote(existingOrder.note ?? "");
    }
  }, [existingOrder]);

  const { mutate: updateDeliveryOrder, isPending } = useMutation({
    mutationFn: () =>
      request<DeliveryOrder>(
        `/api/v1/facility/${facilityId}/order/delivery/${deliveryOrderId}/`,
        HttpMethod.PUT,
        {
          name,
          note,
          status: existingOrder?.status ?? "draft",
          extensions: existingOrder?.extensions ?? {},
        },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["deliveryOrder", deliveryOrderId],
      });
      toast.success(t("delivery_form_success"));
      navigate(returnPath);
    },
    onError: () => {
      toast.error(t("delivery_form_error"));
    },
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isPending) return;
    if (!name.trim()) {
      toast.error(t("delivery_form_name_error"));
      return;
    }
    updateDeliveryOrder();
  }

  if (isFetching) {
    return (
      <div className="container mx-auto max-w-5xl py-4">
        <Card className="space-y-4 p-4 animate-pulse">
          <div className="h-4 w-1/3 rounded bg-muted" />
          <div className="h-9 rounded bg-muted" />
          <div className="h-4 w-1/4 rounded bg-muted" />
          <div className="h-9 rounded bg-muted" />
          <div className="h-4 w-1/5 rounded bg-muted" />
          <div className="h-20 rounded bg-muted" />
        </Card>
      </div>
    );
  }

  const status = existingOrder?.status;
  const vendorName = existingOrder?.supplier?.name ?? "";

  return (
    <div className="container mx-auto max-w-5xl py-4">
      {/* Header */}
      <div className="mb-6 flex items-start justify-between gap-3">
        <h1 className="flex min-w-0 flex-wrap items-center gap-2 text-xl font-semibold text-foreground">
          {t("delivery_form_edit_title")}
          {status && (
            <Badge variant={STATUS_BADGE_VARIANTS[status] ?? "secondary"}>
              {t(`status_${status}`)}
            </Badge>
          )}
        </h1>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => navigate(returnPath)}
        >
          <X className="size-5" />
          <span className="sr-only">{t("close")}</span>
        </Button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <input type="submit" hidden />
        <Card className="p-0">
          <CardContent className="space-y-4 rounded-md p-4">
            {/* Name + Vendor/Distributor */}
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="delivery-order-name">
                  {t("delivery_form_name_label")}
                </Label>
                <Input
                  id="delivery-order-name"
                  className="h-9"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("delivery_form_name_placeholder")}
                  autoFocus
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="delivery-order-vendor">
                  {t("delivery_form_vendor_label")}
                </Label>
                <ButtonGroup className="w-full min-w-0">
                  <button
                    id="delivery-order-vendor"
                    type="button"
                    role="combobox"
                    aria-expanded={false}
                    disabled
                    title={vendorName || undefined}
                    className={cn(
                      fieldTriggerLayout,
                      fieldTriggerSurface,
                      triggerFocus,
                      "min-w-0 flex-1 justify-between font-normal",
                    )}
                  >
                    <span
                      className={cn(
                        "w-0 min-w-0 flex-1 truncate text-left",
                        !vendorName && "text-muted-foreground",
                      )}
                    >
                      {vendorName || t("delivery_form_vendor_placeholder")}
                    </span>
                  </button>
                  {vendorName && (
                    <button
                      type="button"
                      aria-label={t("clear")}
                      disabled
                      className={cn(
                        fieldTriggerSurface,
                        triggerFocus,
                        "inline-flex size-12 shrink-0 items-center justify-center md:size-10",
                      )}
                    >
                      <X aria-hidden="true" className="size-4" />
                    </button>
                  )}
                </ButtonGroup>
              </div>
            </div>

            {/* Note */}
            <div className="grid gap-2">
              <Label htmlFor="delivery-order-note">
                {t("delivery_form_note_label")}
                <span className="text-sm italic text-muted-foreground">
                  {t("delivery_form_note_optional")}
                </span>
              </Label>
              <Textarea
                id="delivery-order-note"
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        {/* Footer buttons */}
        <div className="flex flex-wrap justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate(returnPath)}
          >
            {t("delivery_form_cancel")}
            <Kbd data-shortcut-id="cancel-action">ESC</Kbd>
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? t("delivery_form_saving") : t("delivery_form_save")}
            <Kbd data-shortcut-id="enter-action">ENTER</Kbd>
          </Button>
        </div>
      </form>
    </div>
  );
}
