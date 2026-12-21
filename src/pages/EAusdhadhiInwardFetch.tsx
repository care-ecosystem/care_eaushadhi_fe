import {
  Ban,
  ChevronLeft,
  CircleAlert,
  Loader2Icon,
  RefreshCw,
  PencilLine,
  EllipsisVertical,
} from "lucide-react";
import { useAppNavigate } from "@/hooks/useAppNavigate";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { request } from "@/apis/query";
import { HttpMethod } from "@/apis/types";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Trans, useTranslation } from "react-i18next";
import { toast } from "sonner";
import { I18NNAMESPACE, POLL_STEP_MS, POLLING_TIMEOUT } from "@/lib/contants";
import { useInstituteMapping } from "@/contexts/InstituteMappingContext";
import { formatDateTime } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface Props {
  facilityId: string;
  locationId: string;
  deliveryOrderId: string;
}
interface Organization {
  id: string;
  name: string;
}
interface Location {
  id: string;
  name: string;
}
interface User {
  first_name: string;
  last_name: string;
}
interface DeliveryOrder {
  id: string;
  name: string;
  status: "draft" | "pending" | "completed" | "abandoned" | "entered_in_error";
  note?: string;
  supplier?: Organization;
  origin?: Location;
  destination: Location;
  created_date: string;
  created_by: User;
}
interface InwardRecord {
  id: string;
  facility_id: string;
  inward_date: string;
  sync_status: string;
  items_initial_count: number;
  items_current_count: number;
  meta?: {
    error_code?: string;
    error_message?: string;
    error_details?: Record<string, unknown>;
    failed_at?: string;
  } | null;
}

interface InwardRecordsResponse {
  count: number;
  results: InwardRecord[];
}
interface InitiateInwardFetchPayload {
  facility_id: string;
  inward_date: string;
  triggered_by: "USER";
  force_refresh: boolean;
}

const STATUS_BADGE_VARIANTS = {
  draft: "secondary",
  pending: "yellow",
  completed: "green",
  abandoned: "destructive",
  entered_in_error: "destructive",
} as const satisfies Record<DeliveryOrder["status"], BadgeVariant>;

// ── Inward state machine ───────────────────────────────────────────────────
type InwardUIState =
  | "loading" // initial load / mid-retry in flight
  | "fetching" // record exists with sync_status === "FETCHING"
  | "retry" // count=0, FAILED, or FETCHED with items_current_count=0
  | "redirect"; // FETCHED with items_current_count > 0 → navigate away

function resolveInwardState(
  isRetrying: boolean,
  isInwardLoading: boolean,
  inwardRecords: InwardRecordsResponse | undefined,
): InwardUIState {
  // While a retry POST is in flight or we haven't loaded yet
  if (isRetrying || isInwardLoading || inwardRecords === undefined) {
    return "loading";
  }

  const record = inwardRecords.results[0];

  // No records at all
  if (inwardRecords.count === 0 || !record) return "retry";

  // eAushadhi is still syncing
  if (record.sync_status === "FETCHING") return "fetching";

  // Sync finished — check item counts
  if (record.sync_status === "FETCHED") {
    return record.items_current_count > 0 ? "redirect" : "retry";
  }

  // FAILED or any other terminal error status
  return "retry";
}

export default function EAusdhadhiInwardFetch({
  facilityId,
  locationId,
  deliveryOrderId,
}: Props) {
  const navigate = useAppNavigate();
  const queryClient = useQueryClient();
  const { t } = useTranslation(I18NNAMESPACE);
  const { meta } = useInstituteMapping();
  // useRef so refetchInterval closure always reads the current value
  const isRetryingRef = useRef(false);
  const pollCountRef = useRef(0);

  const [isRetrying, setIsRetrying] = useState(false);
  const [fetchTimedOut, setFetchTimedOut] = useState(false);
  const [confirmStatus, setConfirmStatus] = useState<
    "entered_in_error" | "abandoned" | null
  >(null);
  const fetchTimedOutRef = useRef(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { inward_date, inward_date_api } = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("inward_date")?.replace("?", "") ?? null;

    const parsed = raw
      ? (() => {
          const [month, day, year] = raw.split("/");
          return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
        })()
      : null;

    const apiFormat = raw
      ? (() => {
          const [month, day, year] = raw.split("/");
          return `${day.padStart(2, "0")}/${month.padStart(2, "0")}/${year}`;
        })()
      : null;

    return {
      inward_date: parsed,
      inward_date_api: apiFormat,
    };
  }, []);

  const addManuallyBasePath = `/facility/${facilityId}/locations/${locationId}/eaushadhi/delivery/${deliveryOrderId}`;
  const returnPath = `/facility/${facilityId}/locations/${locationId}/inventory/external/deliveries/incoming`;
  const nativeAddManuallyPath = `/facility/${facilityId}/locations/${locationId}/inventory/external/deliveries/outgoing/${deliveryOrderId}`;

  const inwardQueryKey = ["inwardRecords", facilityId, inward_date];

  // ── Fetch delivery order ────────────────────────────────────────────────
  const { data: deliveryOrder, isLoading: isDeliveryOrderLoading } = useQuery({
    queryKey: ["deliveryOrder", deliveryOrderId],
    queryFn: () =>
      request<DeliveryOrder>(
        `/api/v1/facility/${facilityId}/order/delivery/${deliveryOrderId}/`,
        HttpMethod.GET,
      ),
  });

  // Closed delivery orders (entered in error / abandoned) don't need inward fetching
  const isDeliveryClosed =
    deliveryOrder?.status === "entered_in_error" ||
    deliveryOrder?.status === "abandoned";

  // ── Poll inward records ─────────────────────────────────────────────────
  const { data: inwardRecords, isLoading: isInwardLoading } =
    useQuery<InwardRecordsResponse>({
      queryKey: inwardQueryKey,
      queryFn: () =>
        request<InwardRecordsResponse>(
          "/api/care_eaushadhi/inward-records/",
          HttpMethod.GET,
          { facility_id: facilityId, inward_date },
        ),
      enabled: !!inward_date && !!deliveryOrder && !isDeliveryClosed,
      refetchInterval: (query) => {
        // Always read from refs — never stale inside this closure
        if (fetchTimedOutRef.current) return false;
        const delay = (pollCountRef.current + 1) * POLL_STEP_MS;
        if (isRetryingRef.current) return delay;
        const data = query.state.data;
        if (!data) return delay;
        if (data.count === 0) return false;
        const record = data.results[0];
        if (record?.sync_status === "FETCHING") {
          pollCountRef.current += 1;
          return delay;
        }
        // Terminal status — stop polling
        return false;
      },
    });

  useEffect(() => {
    if (isDeliveryClosed) return;
    const record = inwardRecords?.results[0];

    if (record?.sync_status === "FAILED") {
      // Build error message from meta if available, otherwise use generic
      let errorMsg = "Failed to fetch inward records from eAushadhi";

      if (record?.meta?.error_code && record?.meta?.error_message) {
        errorMsg = `${record.meta.error_code}: ${record.meta.error_message}`;
      } else if (record?.meta?.error_code) {
        errorMsg = record.meta.error_code;
      } else if (record?.meta?.error_message) {
        errorMsg = record.meta.error_message;
      }

      toast.error(errorMsg);
    }
  }, [
    isDeliveryClosed,
    inwardRecords?.results[0]?.sync_status,
    inwardRecords?.results[0]?.meta,
  ]);
  // ═══════════════════════════════════════════════════════════════════════

  // ── Initiate inward fetch ───────────────────────────────────────────────
  const { mutate: initiateInwardFetch, isPending: isInitiating } = useMutation({
    mutationFn: (forceRefresh: boolean) =>
      request<unknown>(
        "/api/care_eaushadhi/initiate-inward-fetch/",
        HttpMethod.POST,
        {
          facility_id: facilityId,
          inward_date: inward_date_api ?? "",
          triggered_by: "USER",
          force_refresh: forceRefresh,
        } satisfies InitiateInwardFetchPayload,
      ),
    onSuccess: () => {
      // Set ref first — immediately visible to the refetchInterval closure
      isRetryingRef.current = true;
      pollCountRef.current = 0;
      setIsRetrying(true);
      queryClient.invalidateQueries({ queryKey: inwardQueryKey });
    },
  });

  // ── Update delivery order status ────────────────────────────────────────
  const { mutate: updateStatus, isPending: isUpdating } = useMutation({
    mutationFn: (data: { status: string; note?: string }) =>
      request(
        `/api/v1/facility/${facilityId}/order/delivery/${deliveryOrderId}/`,
        HttpMethod.PUT,
        {
          ...deliveryOrder,
          status: data.status,
          note: data.note || deliveryOrder?.note,
          supplier: deliveryOrder?.supplier?.id,
          origin: deliveryOrder?.origin?.id,
          destination: deliveryOrder?.destination.id,
        },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["deliveryOrder", deliveryOrderId],
      });
      toast.success(t("delivery_show_status_updated"));
    },
    onError: (error: any) => {
      const errorMsg = error?.message || t("delivery_show_status_error");
      toast.error(errorMsg);
    },
  });

  // ── Clear retrying state once a terminal status arrives ─────────────────
  useEffect(() => {
    if (!isRetrying || !inwardRecords) return;
    const record = inwardRecords.results[0];
    const isTerminal =
      inwardRecords.count === 0 ||
      (record && record.sync_status !== "FETCHING");
    if (isTerminal) {
      isRetryingRef.current = false;
      setIsRetrying(false);
    }
  }, [inwardRecords, isRetrying]);

  // ── Resolve unified UI state ────────────────────────────────────────────
  const inwardUIState = resolveInwardState(
    isRetrying || isInitiating,
    isInwardLoading,
    inwardRecords,
  );

  // ── Fetch timeout — show message after 10 s of continuous polling ───────
  useEffect(() => {
    if (inwardUIState === "fetching" || inwardUIState === "loading") {
      if (!timeoutRef.current) {
        timeoutRef.current = setTimeout(() => {
          fetchTimedOutRef.current = true;
          setFetchTimedOut(true);
        }, POLLING_TIMEOUT);
      }
    } else {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      fetchTimedOutRef.current = false;
      setFetchTimedOut(false);
    }
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };
  }, [inwardUIState]);

  // ── Navigation — fires only when state machine says redirect ────────────
  useEffect(() => {
    if (isDeliveryClosed || inwardUIState !== "redirect") return;
    const record = inwardRecords?.results[0];
    if (!record) return;
    navigate(`${addManuallyBasePath}?inward_record_id=${record.id}`);
  }, [
    isDeliveryClosed,
    inwardUIState,
    inwardRecords,
    addManuallyBasePath,
    navigate,
  ]);

  // ── Handlers ────────────────────────────────────────────────────────────
  function handleRetry() {
    initiateInwardFetch(true);
  }

  function handleAddManually(recordId?: string) {
    const record = inwardRecords?.results[0];
    const shouldUseNativeRoute =
      !record ||
      record.sync_status === "FAILED" ||
      (record.sync_status === "FETCHED" && record.items_current_count === 0);

    if (shouldUseNativeRoute) {
      navigate(nativeAddManuallyPath);
    } else {
      const url = recordId
        ? `${addManuallyBasePath}?inward_record_id=${recordId}`
        : addManuallyBasePath;
      navigate(url);
    }
  }

  // ── Page-level loading / not found ──────────────────────────────────────
  if (isDeliveryOrderLoading || (isInwardLoading && !deliveryOrder)) {
    return (
      <div className="w-full px-6 py-6 max-w-5xl mx-auto">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-gray-200 rounded w-1/3" />
          <div className="h-4 bg-gray-200 rounded w-1/2" />
          <div className="h-4 bg-gray-200 rounded w-3/4" />
        </div>
      </div>
    );
  }

  if (!deliveryOrder) {
    return (
      <div className="w-full px-6 py-6 max-w-5xl mx-auto">
        <p className="text-gray-500">{t("delivery_fetch_not_found")}</p>
      </div>
    );
  }

  // ── Inward section ───────────────────────────────────────────────────────
  function renderInwardSection() {
    // "loading" covers: initial load, mid-retry POST, FETCHING poll
    if (inwardUIState === "loading" || inwardUIState === "fetching") {
      return (
        <div className="flex items-center justify-center px-4 py-10 flex-col gap-4">
          <h2 className="text-lg text-gray-700">
            {t("delivery_fetch_loading_title")}
          </h2>
          <Loader2Icon className="animate-spin text-gray-500 size-6" />
          <p className="text-sm text-gray-500">
            {fetchTimedOut
              ? t("delivery_fetch_timeout_desc")
              : t("delivery_fetch_loading_desc")}
          </p>
        </div>
      );
    }

    // "redirect" — useEffect handles navigation; show brief spinner to avoid flash
    if (inwardUIState === "redirect") {
      return (
        <div className="flex items-center justify-center px-4 py-10 flex-col gap-4">
          <Loader2Icon className="animate-spin text-gray-400 size-6" />
          <p className="text-sm text-gray-400">
            {t("delivery_fetch_redirecting")}
          </p>
        </div>
      );
    }

    // "retry" — count=0, FAILED, or FETCHED with zero items
    const record = inwardRecords?.results[0];
    const isFailed = record?.sync_status === "FAILED";
    const isFetchedEmpty =
      record?.sync_status === "FETCHED" && record.items_current_count === 0;

    const heading = isFailed
      ? t("delivery_fetch_sync_failed")
      : t("delivery_fetch_no_records");
    const description = isFailed
      ? t("delivery_fetch_failed_desc")
      : isFetchedEmpty
        ? t("delivery_fetch_empty_desc")
        : t("delivery_fetch_no_records_desc");
    const retryLabel = isInitiating
      ? t("delivery_fetch_retrying")
      : isFailed
        ? t("delivery_fetch_retry")
        : t("delivery_fetch_refetch");

    return (
      <div className="flex items-center justify-center px-4 py-10 flex-col gap-4">
        <div className="flex flex-col items-center gap-2 text-center">
          <span
            className={`inline-flex items-center justify-center size-10 rounded-full ${
              isFailed ? "bg-red-100" : "bg-yellow-100"
            }`}
          >
            <span
              className={`text-lg font-bold ${
                isFailed ? "text-red-600" : "text-yellow-600"
              }`}
            >
              {isFailed ? "!" : "∅"}
            </span>
          </span>
          <h2 className="text-lg font-semibold text-gray-800">{heading}</h2>
          <p className="text-sm text-gray-500 max-w-sm">{description}</p>
        </div>
        <div className="flex gap-3 flex-wrap justify-center">
          <Button
            onClick={handleRetry}
            disabled={isInitiating}
            className="flex items-center gap-2"
          >
            {isInitiating ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            {t("delivery_fetch_from_eaushadhi")}
          </Button>
          {meta?.manual_addition && (
            <Button
              variant="outline"
              onClick={() => handleAddManually(record?.id)}
              className="flex items-center gap-2"
            >
              <PencilLine className="size-4" />
              {t("delivery_fetch_add_manually")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full px-6 py-6 space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-4">
          <Button
            size="icon"
            variant="outline"
            className="shrink-0"
            onClick={() => navigate(returnPath)}
          >
            <ChevronLeft />
          </Button>
          <div>
            <h1 className="text-xl font-semibold text-gray-900">
              {deliveryOrder.name}
            </h1>
            <p className="text-sm text-gray-700">
              <Trans
                t={t}
                i18nKey="delivery_request_from_to"
                values={{
                  from:
                    deliveryOrder.origin?.name ||
                    deliveryOrder.supplier?.name ||
                    "—",
                  to: deliveryOrder.destination?.name || "—",
                }}
                components={{
                  strong: <span className="font-semibold text-gray-700" />,
                }}
              />
            </p>
          </div>
        </div>

        {/* Actions Dropdown Menu */}
        {deliveryOrder.status !== "completed" &&
          deliveryOrder.status !== "entered_in_error" &&
          deliveryOrder.status !== "abandoned" && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                aria-label={t("actions")}
              >
                <EllipsisVertical className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {/* Mark as Entered in Error */}
              <DropdownMenuItem asChild>
                <Button
                  variant="ghost"
                  onClick={() => setConfirmStatus("entered_in_error")}
                  disabled={isUpdating}
                  className="w-full flex justify-stretch"
                >
                  <CircleAlert className="size-4" />
                  <span>{t("delivery_show_mark_entered_in_error")}</span>
                </Button>
              </DropdownMenuItem>

              {/* Mark as Abandoned */}
              <DropdownMenuItem asChild>
                <Button
                  variant="ghost"
                  onClick={() => setConfirmStatus("abandoned")}
                  disabled={isUpdating}
                  className="w-full flex justify-stretch"
                >
                  <Ban className="size-4" />
                  <span>{t("delivery_show_mark_abandoned")}</span>
                </Button>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <Card>
        <CardContent className="space-y-1 p-4">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            <div>
              <label className="text-sm font-medium text-gray-700">
                {t("delivery_fetch_deliver_to")}
              </label>
              <div className="text-lg font-semibold text-gray-950">
                {deliveryOrder.destination.name}
              </div>
            </div>
            {deliveryOrder.origin && (
              <div>
                <label className="text-sm font-medium text-gray-700">
                  {t("delivery_show_origin")}
                </label>
                <div className="text-lg font-semibold text-gray-950">
                  {deliveryOrder.origin.name}
                </div>
              </div>
            )}
            {deliveryOrder.supplier && (
              <div>
                <label className="text-sm font-medium text-gray-700">
                  {t("delivery_fetch_supplier")}
                </label>
                <div className="text-lg font-semibold text-gray-950">
                  {deliveryOrder.supplier.name}
                </div>
              </div>
            )}
            <div>
              <label className="text-sm font-medium text-gray-700">
                {t("delivery_fetch_status")}
              </label>
              <div>
                <Badge
                  className="rounded-sm"
                  variant={STATUS_BADGE_VARIANTS[deliveryOrder.status]}
                >
                  {t(`status_${deliveryOrder.status}`)}
                </Badge>
              </div>
            </div>
            {deliveryOrder.note && (
              <div>
                <label className="text-sm font-medium text-gray-700">
                  {t("delivery_fetch_note")}
                </label>
                <p className="text-sm whitespace-pre-wrap">
                  {deliveryOrder.note}
                </p>
              </div>
            )}
            <div>
              <label className="text-sm font-medium text-gray-700">
                {t("delivery_fetch_created_by")}
              </label>
              <div className="flex flex-col gap-0.5">
                <span className="font-semibold text-gray-950">
                  {deliveryOrder.created_by.first_name}{" "}
                  {deliveryOrder.created_by.last_name}
                </span>
                <span className="text-xs text-gray-500">
                  {formatDateTime(
                    deliveryOrder.created_date,
                    "hh:mm A; DD/MM/YYYY",
                  )}
                </span>
              </div>
            </div>
            <div>
              <label className="text-sm font-medium text-gray-700">
                {t("delivery_fetch_inward_date")}
              </label>
              <div className="text-lg font-semibold text-gray-950">
                {formatDateTime(inward_date)}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {!isDeliveryClosed && (
        <Card className="py-10">{renderInwardSection()}</Card>
      )}

      <AlertDialog
        open={confirmStatus !== null}
        onOpenChange={(open) => !open && setConfirmStatus(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="capitalize">
              {confirmStatus === "entered_in_error"
                ? t("delivery_show_mark_entered_in_error")
                : t("delivery_show_mark_abandoned")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmStatus === "entered_in_error"
                ? t("delivery_show_entered_in_error_confirmation")
                : t("delivery_show_abandoned_confirmation")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isUpdating}
              onClick={() => {
                if (confirmStatus) {
                  updateStatus({ status: confirmStatus, note: "" });
                }
                setConfirmStatus(null);
              }}
            >
              {t("confirm")}
              <Kbd variant="destructive" data-shortcut-id="submit-action">
                ⇧ + ENTER
              </Kbd>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
