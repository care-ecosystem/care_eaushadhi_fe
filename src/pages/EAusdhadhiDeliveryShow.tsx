import { useMemo, useCallback, useEffect, useState } from "react";
import { Ban, ChevronLeft, CircleAlert, Edit, Printer } from "lucide-react";
import { useAppNavigate } from "@/hooks/useAppNavigate";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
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
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { request } from "@/apis/query";
import { HttpMethod } from "@/apis/types";
import AddSupplyDeliveryForm from "@/pages/AddSupplyDeliveryForm";
import { formatDateTime, getDeliveryPrintPath } from "@/lib/utils";
import { useTranslation } from "react-i18next";
import { I18NNAMESPACE } from "@/lib/contants";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EllipsisVertical } from "lucide-react";

interface Props {
  facilityId: string;
  locationId: string;
  deliveryOrderId: string;
  internal: boolean;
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
interface SupplyDelivery {
  id: string;
  status: "in_progress" | "completed" | "abandoned";
  supplied_item?: {
    id: string;
    product_knowledge?: { name: string; base_unit?: { display: string } };
    batch?: { lot_number: string };
    expiration_date?: string;
  };
  supplied_item_quantity: string;
  supplied_item_condition: "normal" | "damaged";
  supplied_item_type: string;
  supply_request?: { id: string };
  extensions?: Record<string, unknown>;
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
}

const STATUS_BADGE_VARIANTS = {
  draft: "secondary",
  pending: "yellow",
  completed: "green",
  abandoned: "destructive",
  entered_in_error: "destructive",
} as const satisfies Record<DeliveryOrder["status"], BadgeVariant>;

export default function EAusdhadhiDeliveryShow({
  facilityId,
  locationId,
  deliveryOrderId,
}: Props) {
  const navigate = useAppNavigate();
  const queryClient = useQueryClient();
  const { t } = useTranslation(I18NNAMESPACE);
  // ──────────────────────────────────────────────────────────────────────────
  // MODIFICATION: Extract inward_record_id from URL query parameters
  // ──────────────────────────────────────────────────────────────────────────
  const inwardRecordId = useMemo(() => {
    if (typeof window !== "undefined") {
      const searchParams = new URLSearchParams(window.location.search);
      return searchParams.get("inward_record_id") || undefined;
    }
    return undefined;
  }, []);



  const goBackToDeliveryPage = useCallback(() => {
    navigate(
      `/facility/${facilityId}/locations/${locationId}/inventory/external/deliveries/incoming`,
    );
  }, [facilityId, locationId, navigate]);
  // Fetch delivery order
  const { data: deliveryOrder, isLoading } = useQuery({
    queryKey: ["deliveryOrder", deliveryOrderId],
    queryFn: () =>
      request<DeliveryOrder>(
        `/api/v1/facility/${facilityId}/order/delivery/${deliveryOrderId}/`,
        HttpMethod.GET,
      ),
  });

  // Fetch supply deliveries
  const { data: supplyDeliveriesData, isLoading: isLoadingItems } = useQuery({
    queryKey: ["supplyDeliveries", deliveryOrderId],
    queryFn: () =>
      request<{ results: SupplyDelivery[] }>(
        `/api/v1/supply_delivery/`,
        HttpMethod.GET,
        {
          order: deliveryOrderId,
          facility: facilityId,
          ordering: "created_date",
        },
      ),
    enabled: !!deliveryOrderId,
  });

  // Fetch inward record if inwardRecordId is available
  const { data: inwardRecord } = useQuery({
    queryKey: ["inwardRecord", inwardRecordId],
    queryFn: () =>
      request<InwardRecord>(
        `/api/care_eaushadhi/inward-records/${inwardRecordId}/`,
        HttpMethod.GET,
      ),
    enabled: !!inwardRecordId,
  });

  const supplierId = deliveryOrder?.supplier?.id;
  const supplyDeliveries = supplyDeliveriesData?.results ?? [];
  const isRequester = locationId === deliveryOrder?.destination.id;
  const hasInProgressItems = supplyDeliveries.some(
    (d) => d.status === "in_progress",
  );

  // Update delivery order status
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
    onSuccess: (response: any) => {
      queryClient.invalidateQueries({
        queryKey: ["deliveryOrder", deliveryOrderId],
      });
      toast.success(t("delivery_show_status_updated"));

      // If status is pending, redirect to outgoing page
      if (response?.status === "pending") {
        const redirectPath = `/facility/${facilityId}/locations/${locationId}/inventory/external/deliveries/outgoing/${deliveryOrderId}`;
        navigate(redirectPath);
      }
    },
    onError: (error: any) => {
      const errorMsg = error?.message || t("delivery_show_status_error");
      toast.error(errorMsg);
    },
  });

  const [confirmStatus, setConfirmStatus] = useState<
    "entered_in_error" | "abandoned" | null
  >(null);

  const isDraft = deliveryOrder?.status === "draft";
  const canApprove = isDraft && !isUpdating && supplyDeliveries.length > 0;

  const goToPrint = () =>
    navigate(getDeliveryPrintPath(facilityId, locationId, deliveryOrderId));
  const goToEdit = () =>
    navigate(
      `/facility/${facilityId}/locations/${locationId}/eaushadhi/delivery/${deliveryOrderId}/edit?inward_record_id=${inwardRecordId}`,
    );
  const approve = () =>
    updateStatus({ status: "pending", note: deliveryOrder?.note });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.key.toLowerCase() !== "m") return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, select, [contenteditable=''], [contenteditable='true']",
        ) ||
        document.querySelector(
          "[role='dialog'][data-open], [role='alertdialog'][data-open], [role='menu'][data-open], [role='listbox']",
        )
      ) {
        return;
      }
      const button = document
        .querySelector("[data-shortcut-id='mark-as']")
        ?.closest("button");
      if (!button || button.disabled) return;
      e.preventDefault();
      button.click();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (isLoading) {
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
        <p className="text-gray-500">{t("delivery_show_not_found")}</p>
      </div>
    );
  }

  return (
    <div className="w-full px-6 py-6 space-y-6 mx-auto">
      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-4">
          <button
            onClick={goBackToDeliveryPage}
            className="inline-flex items-center justify-center rounded-md border border-gray-200 bg-white p-2 text-gray-500 hover:bg-gray-50 hover:text-gray-700 transition-colors"
          >
            <ChevronLeft className="size-4" />
          </button>
          <div>
            <h1 className="text-xl font-semibold text-gray-900">
              {deliveryOrder.name}
            </h1>
            <p className="text-sm text-gray-500">
              {t("delivery_show_dispatch_from")}{" "}
              <span className="font-medium">
                {deliveryOrder.supplier?.name ??
                  deliveryOrder.origin?.name ??
                  "—"}
              </span>{" "}
              {t("delivery_show_to")}{" "}
              <span className="font-medium">
                {deliveryOrder.destination.name}
              </span>
              .
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          {/* Print */}
          <Button variant="outline" onClick={goToPrint}>
            <Printer className="size-4" /> {t("delivery_show_print")}
            <Kbd data-shortcut-id="print-button">P</Kbd>
          </Button>

          {/* Edit — draft only */}
          {isDraft && (
            <Button variant="outline" onClick={goToEdit}>
              <Edit /> {t("delivery_show_edit")}
              <Kbd data-shortcut-id="edit-button">E</Kbd>
            </Button>
          )}

          {/* Mark as Approved — draft only */}
          {isDraft && (
            <Button onClick={approve} disabled={!canApprove}>
              {isUpdating
                ? t("delivery_show_updating")
                : t("delivery_show_mark_approved")}
              <Kbd data-shortcut-id="mark-as">M</Kbd>
            </Button>
          )}
          {/* Actions Dropdown Menu */}
          {deliveryOrder.status !== "completed" &&
            deliveryOrder.status !== "entered_in_error" &&
            deliveryOrder.status !== "abandoned" &&
            !hasInProgressItems && (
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
      </div>

      {/* ── Delivery Info Card ── */}
      <div className="border border-gray-200 rounded-lg bg-white p-4 shadow-sm">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          <div>
            <p className="text-sm font-medium text-gray-500">
              {t("delivery_show_deliver_to")}
            </p>
            <p className="text-lg font-semibold text-gray-900">
              {deliveryOrder.destination.name}
            </p>
          </div>
          {deliveryOrder.supplier && (
            <div>
              <p className="text-sm font-medium text-gray-500">
                {t("delivery_show_supplier")}
              </p>
              <p className="text-lg font-semibold text-gray-900">
                {deliveryOrder.supplier.name}
              </p>
            </div>
          )}
          <div>
            <p className="text-sm font-medium text-gray-500">
              {t("delivery_show_status")}
            </p>
            <Badge
              className="rounded-sm"
              variant={STATUS_BADGE_VARIANTS[deliveryOrder.status]}
            >
              {t(`status_${deliveryOrder.status}`)}
            </Badge>
          </div>
          {deliveryOrder.note && (
            <div>
              <p className="text-sm font-medium text-gray-500">
                {t("delivery_show_note")}
              </p>
              <p className="text-sm text-gray-700">{deliveryOrder.note}</p>
            </div>
          )}
          <div>
            <p className="text-sm font-medium text-gray-500">
              {t("delivery_show_created_by")}
            </p>
            <p className="text-base font-semibold text-gray-900">
              {deliveryOrder.created_by.first_name}{" "}
              {deliveryOrder.created_by.last_name}
            </p>
            <p className="text-xs text-gray-500">
              {formatDateTime(deliveryOrder.created_date, "DD/MM/YYYY hh:mm A")}
            </p>
          </div>
          <div>
            <p className="text-sm font-medium text-gray-500">
              {t("delivery_show_inward_date")}
            </p>
            <p className="text-base font-semibold text-gray-900">
              {formatDateTime(inwardRecord?.inward_date)}
            </p>
          </div>
        </div>
      </div>

      {/* ── Supply Deliveries Section ── */}
      <div className="border border-gray-200 rounded-lg bg-white shadow-sm">
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
          <h2 className="text-base font-semibold text-gray-900">
            {isRequester
              ? deliveryOrder.status === "completed"
                ? t("delivery_show_items_updated")
                : t("delivery_show_items_to_receive")
              : t("delivery_show_supply_deliveries")}
          </h2>
        </div>

        <div className="p-4 space-y-4">
          {/* Loading skeleton */}
          {isLoadingItems ? (
            <div className="space-y-2 animate-pulse">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-4 bg-gray-200 rounded w-3/4" />
              ))}
            </div>
          ) : (
            <>
              {/* Items table */}
              {supplyDeliveries.length > 0 && (
                <div className="rounded-md border border-gray-200 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-3 py-2 text-left font-semibold text-gray-700">
                          {t("delivery_show_product")}
                        </th>
                        <th className="px-3 py-2 text-left font-semibold text-gray-700">
                          {t("delivery_show_batch")}
                        </th>
                        <th className="px-3 py-2 text-left font-semibold text-gray-700">
                          {t("delivery_show_expiry")}
                        </th>
                        <th className="px-3 py-2 text-left font-semibold text-gray-700">
                          {t("delivery_show_qty")}
                        </th>
                        <th className="px-3 py-2 text-left font-semibold text-gray-700">
                          {t("delivery_show_condition")}
                        </th>
                        <th className="px-3 py-2 text-left font-semibold text-gray-700">
                          {t("delivery_show_status_col")}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {supplyDeliveries.map((d) => (
                        <tr key={d.id} className="hover:bg-gray-50">
                          <td className="px-3 py-2 font-medium">
                            {d.supplied_item?.product_knowledge?.name ?? "—"}
                          </td>
                          <td className="px-3 py-2 text-gray-600">
                            {d.supplied_item?.batch?.lot_number ?? "—"}
                          </td>
                          <td className="px-3 py-2 text-gray-600">
                            {formatDateTime(d.supplied_item?.expiration_date, "MM/DD/YYYY")}
                          </td>
                          <td className="px-3 py-2 text-gray-600">
                            {parseFloat(d.supplied_item_quantity).toFixed(2)}{" "}
                            {d.supplied_item?.product_knowledge?.base_unit
                              ?.display ?? ""}
                          </td>
                          <td className="px-3 py-2 text-gray-600 capitalize">
                            {d.supplied_item_condition}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`text-xs font-semibold px-2 py-0.5 rounded-sm whitespace-nowrap border ${
                                d.status === "completed"
                                  ? "bg-green-100 text-green-700 border-green-200"
                                  : d.status === "abandoned"
                                    ? "bg-red-100 text-red-700 border-red-200"
                                    : d.status === "in_progress"
                                      ? "bg-blue-100 text-blue-700 border-blue-200"
                                      : "bg-yellow-100 text-yellow-700 border-yellow-200"
                              }`}
                            >
                              {t(`status_${d.status}`)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Add items form — draft only */}
              {deliveryOrder.status === "draft" && (
                <AddSupplyDeliveryForm
                  facilityId={facilityId}
                  deliveryOrderId={deliveryOrderId}
                  supplierId={supplierId}
                  destination={deliveryOrder.destination.id}
                  inwardRecordId={inwardRecordId}
                  inwardDate={inwardRecord?.inward_date}
                  supplyDeliveriesCount={supplyDeliveries?.length}
                  onSuccess={() => {
                    queryClient.invalidateQueries({
                      queryKey: ["supplyDeliveries", deliveryOrderId],
                    });
                  }}
                />
              )}
            </>
          )}
        </div>
      </div>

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