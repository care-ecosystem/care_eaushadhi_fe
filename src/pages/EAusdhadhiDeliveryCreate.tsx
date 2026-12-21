import { useState, useEffect, useMemo, useRef } from "react";
import { CalendarIcon, X } from "lucide-react";
import { useAppNavigate } from "@/hooks/useAppNavigate";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Autocomplete from "@/components/ui/autocomplete";
import { Card, CardContent } from "@/components/ui/card";
import { FormSkeleton } from "@/components/Common/SkeletonLoading";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { request } from "@/apis/query";
import { HttpMethod } from "@/apis/types";
import { useTranslation } from "react-i18next";
import { I18NNAMESPACE } from "@/lib/contants";
import { useInstituteMapping } from "@/contexts/InstituteMappingContext";
import {
  cn,
  formatDateForEaushadhiAPI,
  formatDateForURL,
  formatDateTime,
} from "@/lib/utils";

interface Props {
  facilityId: string;
  locationId: string;
  deliveryOrderId?: string;
}

interface InitiateInwardFetchPayload {
  facility_id: string;
  inward_date: string;
  triggered_by: "USER";
  force_refresh: boolean;
}

type FieldErrors = Partial<Record<"name" | "supplier" | "inwardDate", string>>;

// Field ids in form order, to focus the first invalid one on submit
const FIELD_IDS: Record<keyof FieldErrors, string> = {
  name: "delivery-order-name",
  supplier: "delivery-order-vendor",
  inwardDate: "inward-date",
};

// Returns today's date formatted as YYYY-MM-DD (ISO format for date input)
function getTodayFormatted() {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, "0");
  const dd = String(today.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export default function EAusdhadhiDeliveryCreate({
  facilityId,
  locationId,
}: Props) {
  const navigate = useAppNavigate();
  const { t } = useTranslation(I18NNAMESPACE);
  const {
    supplierMappings,
    defaultSupplier,
    meta,
    instituteMapping,
    isLoading,
  } = useInstituteMapping();

  const [name, setName] = useState(t("fetch_page_default_name"));
  const [supplier, setSupplier] = useState("");
  const [note, setNote] = useState("");
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [inwardDate, setInwardDate] = useState(getTodayFormatted());
  const inwardDatePickerRef = useRef<HTMLInputElement>(null);

  const openInwardDatePicker = () => {
    const picker = inwardDatePickerRef.current;
    if (!picker || picker.disabled) return;
    try {
      picker.showPicker();
    } catch {
      picker.focus();
      picker.click();
    }
  };
  const returnPath = `/facility/${facilityId}/locations/${locationId}/inventory/external/deliveries/incoming`;

  useEffect(() => {
    if (defaultSupplier) {
      setSupplier(defaultSupplier.supplier_id);
    }
  }, [defaultSupplier?.supplier_id]);

  // Initiate inward fetch API
  const { mutateAsync: initiateInwardFetch } = useMutation({
    mutationFn: (forceRefresh: boolean) =>
      request<unknown>(
        "/api/care_eaushadhi/initiate-inward-fetch/",
        HttpMethod.POST,
        {
          facility_id: facilityId,
          inward_date: formatDateForEaushadhiAPI(inwardDate),
          triggered_by: "USER",
          force_refresh: forceRefresh,
        } satisfies InitiateInwardFetchPayload,
      ),
  });

  const { mutate: createDeliveryOrder, isPending } = useMutation({
    mutationFn: () =>
      request(
        `/api/v1/facility/${facilityId}/order/delivery/`,
        HttpMethod.POST,
        {
          name,
          supplier,
          destination: locationId,
          note,
          inward_date: inwardDate,
          status: "draft",
          extensions: {},
        },
      ),
    onSuccess: async (data: any) => {
      toast.success(t("fetch_page_success"));

      // Initiate inward fetch before redirecting
      try {
        await initiateInwardFetch(false);
      } catch (error) {
        console.error("Failed to initiate inward fetch:", error);
        // Continue with navigation even if fetch fails
      }

      const formattedDate = formatDateForURL(inwardDate);
      navigate(
        `/facility/${facilityId}/locations/${locationId}/eaushadhi/delivery/${data.id}/fetch-inward?inward_date=${formattedDate}`,
      );
    },
    onError: () => {
      toast.error(t("fetch_page_error"));
    },
  });

  // Prepare supplier options (deduplicated by supplier_id)
  const supplierOptions = useMemo(
    () =>
      Array.from(
        new Map(
          supplierMappings.map((mapping) => [
            mapping.supplier_id,
            { value: mapping.supplier_id, label: mapping.supplier_name },
          ]),
        ).values(),
      ),
    [supplierMappings],
  );

  // Like care_fe's react-hook-form setup: errors show only after the first
  // submit, then update as the fields change.
  const validationErrors: FieldErrors = {
    ...(!name.trim() && { name: t("fetch_page_name_required") }),
    ...(!supplier && { supplier: t("fetch_page_vendor_required") }),
    ...(!inwardDate && { inwardDate: t("fetch_page_inward_date_required") }),
  };
  const errors: FieldErrors = submitAttempted ? validationErrors : {};

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isPending) return;
    setSubmitAttempted(true);
    const firstInvalid = (Object.keys(FIELD_IDS) as (keyof FieldErrors)[]).find(
      (field) => validationErrors[field],
    );
    if (firstInvalid) {
      document.getElementById(FIELD_IDS[firstInvalid])?.focus();
      return;
    }
    createDeliveryOrder();
  }

  const header = (
    <div className="mb-6 flex items-start justify-between gap-3">
      <h1 className="flex min-w-0 flex-wrap items-center gap-2 text-xl font-semibold text-foreground">
        {t("fetch_page_title")}
        <Badge variant="secondary">{t("status_draft")}</Badge>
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
  );

  // Loading state
  if (isLoading) {
    return (
      <div className="container mx-auto max-w-3xl">
        <div className="mb-6">
          <h1 className="text-xl font-semibold text-gray-900">
            {t("fetch_page_title")}
          </h1>
        </div>
        <FormSkeleton rows={10} />
      </div>
    );
  }

  // Error state - no institute mapping or supplier mappings
  if (!instituteMapping || supplierMappings.length === 0) {
    return (
      <div className="container mx-auto max-w-5xl py-4">
        {header}
        <Alert variant="destructive">
          <AlertTitle>{t("fetch_page_config_required")}</AlertTitle>
          <AlertDescription>
            <p>
              {!instituteMapping
                ? t("fetch_page_no_institute_mapping")
                : t("fetch_page_no_supplier_mappings")}
            </p>
            <p className="mt-2">{t("fetch_page_contact_admin")}</p>
            <Button
              type="button"
              variant="outline"
              className="mt-4"
              onClick={() => navigate(returnPath)}
            >
              {t("fetch_page_go_back")}
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-5xl py-4">
      {header}

      <form onSubmit={handleSubmit} className="space-y-6">
        <input type="submit" hidden />
        <Card className="p-0">
          <CardContent className="space-y-4 rounded-md p-4">
            {/* Name + Vendor/Distributor */}
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label
                  htmlFor="delivery-order-name"
                  className={cn(errors.name && "text-destructive")}
                >
                  {t("fetch_page_name_label")}
                </Label>
                <Input
                  id="delivery-order-name"
                  className="h-9"
                  placeholder={t("fetch_page_name_placeholder")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-invalid={!!errors.name}
                  aria-describedby={
                    errors.name ? "delivery-order-name-error" : undefined
                  }
                  autoFocus
                />
                {errors.name && (
                  <p
                    id="delivery-order-name-error"
                    className="text-sm text-destructive"
                  >
                    {errors.name}
                  </p>
                )}
              </div>

              <div className="grid gap-2">
                <Label
                  htmlFor="delivery-order-vendor"
                  className={cn(errors.supplier && "text-destructive")}
                >
                  {t("fetch_page_vendor_label")}
                </Label>
                <Autocomplete
                  id="delivery-order-vendor"
                  options={supplierOptions}
                  value={supplier}
                  onChange={setSupplier}
                  placeholder={t("fetch_page_vendor_placeholder")}
                  inputPlaceholder={t("fetch_page_vendor_search_placeholder")}
                  noOptionsMessage={t("fetch_page_vendor_no_options")}
                  aria-invalid={!!errors.supplier}
                  aria-describedby={
                    errors.supplier ? "delivery-order-vendor-error" : undefined
                  }
                />
                {errors.supplier && (
                  <p
                    id="delivery-order-vendor-error"
                    className="text-sm text-destructive"
                  >
                    {errors.supplier}
                  </p>
                )}
              </div>
            </div>

            {/* Inward Date */}
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label
                  htmlFor="inward-date"
                  className={cn(errors.inwardDate && "text-destructive")}
                >
                  {t("fetch_page_inward_date_label")}
                  <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <input
                    ref={inwardDatePickerRef}
                    type="date"
                    tabIndex={-1}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 opacity-0"
                    value={inwardDate}
                    onChange={(e) => setInwardDate(e.target.value)}
                    disabled={meta?.disable_inward_date}
                  />
                  <Input
                    id="inward-date"
                    type="text"
                    readOnly
                    placeholder="DD/MM/YYYY"
                    className="relative h-9 cursor-pointer pr-9"
                    value={inwardDate ? formatDateTime(inwardDate) : ""}
                    onClick={openInwardDatePicker}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openInwardDatePicker();
                      }
                    }}
                    disabled={meta?.disable_inward_date}
                    aria-invalid={!!errors.inwardDate}
                    aria-describedby={
                      errors.inwardDate ? "inward-date-error" : undefined
                    }
                  />
                  <CalendarIcon
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                </div>
                {errors.inwardDate && (
                  <p
                    id="inward-date-error"
                    className="text-sm text-destructive"
                  >
                    {errors.inwardDate}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {meta?.disable_inward_date
                    ? t("fetch_page_inward_date_disabled_hint")
                    : t("fetch_page_inward_date_enabled_hint")}
                </p>
              </div>
            </div>

            {/* Note */}
            <div className="grid gap-2">
              <Label htmlFor="delivery-order-note">
                {t("fetch_page_note_label")}
                <span className="text-sm italic text-muted-foreground">
                  {t("fetch_page_note_optional")}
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
            {t("fetch_page_cancel")}
            <Kbd data-shortcut-id="cancel-action">ESC</Kbd>
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? t("fetch_page_fetching") : t("fetch_page_fetch")}
            <Kbd data-shortcut-id="enter-action">ENTER</Kbd>
          </Button>
        </div>
      </form>
    </div>
  );
}
