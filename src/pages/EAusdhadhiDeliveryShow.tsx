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
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Kbd } from "@/components/ui/kbd";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { request } from "@/apis/query";
import { HttpMethod } from "@/apis/types";
import AddSupplyDeliveryForm from "@/pages/AddSupplyDeliveryForm";
import { formatDateTime, getDeliveryPrintPath } from "@/lib/utils";
import { Trans, useTranslation } from "react-i18next";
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

// Same colours as care_fe's SUPPLY_DELIVERY_STATUS_COLORS and
// SUPPLY_DELIVERY_CONDITION_COLORS.
const SUPPLY_DELIVERY_STATUS_VARIANTS = {
  in_progress: "blue",
  completed: "green",
  abandoned: "destructive",
} as const satisfies Record<SupplyDelivery["status"], BadgeVariant>;

const SUPPLY_DELIVERY_CONDITION_VARIANTS = {
  normal: "secondary",
  damaged: "destructive",
} as const satisfies Record<
  SupplyDelivery["supplied_item_condition"],
  BadgeVariant
>;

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
          <Button
            size="icon"
            variant="outline"
            className="shrink-0"
            onClick={goBackToDeliveryPage}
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

      {/* ── Delivery Info Card*/}
      <Card>
        <CardContent className="space-y-1 p-4">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            <div>
              <label className="text-sm font-medium text-gray-700">
                {t("delivery_show_deliver_to")}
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
                  {t("delivery_show_supplier")}
                </label>
                <div className="text-lg font-semibold text-gray-950">
                  {deliveryOrder.supplier.name}
                </div>
              </div>
            )}
            <div>
              <label className="text-sm font-medium text-gray-700">
                {t("delivery_show_status")}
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
                  {t("delivery_show_note")}
                </label>
                <p className="text-sm whitespace-pre-wrap">
                  {deliveryOrder.note}
                </p>
              </div>
            )}
            <div>
              <label className="text-sm font-medium text-gray-700">
                {t("delivery_show_created_by")}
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
                {t("delivery_show_inward_date")}
              </label>
              <div className="text-lg font-semibold text-gray-950">
                {formatDateTime(inwardRecord?.inward_date)}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Supply Deliveries Section ── */}
      <Card>
        <CardHeader className="text-lg flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>
            {isRequester
              ? deliveryOrder.status === "completed"
                ? t("delivery_show_items_updated")
                : t("delivery_show_items_to_receive")
              : t("delivery_show_supply_deliveries")}
          </CardTitle>
        </CardHeader>

        <CardContent className="p-2 space-y-4">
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
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="sticky left-0 z-20 border-r border-gray-200 bg-gray-100 shadow-[1px_0_0_0_var(--color-gray-300)]">
                        {t("delivery_show_product")}
                      </TableHead>
                      <TableHead>{t("delivery_show_batch")}</TableHead>
                      <TableHead>{t("delivery_show_expiry")}</TableHead>
                      <TableHead>{t("delivery_show_qty")}</TableHead>
                      <TableHead>{t("delivery_show_status_col")}</TableHead>
                      <TableHead>{t("delivery_show_condition")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="text-sm">
                    {supplyDeliveries.map((d) => {
                      const productId = d.supplied_item?.id;
                      const productName =
                        d.supplied_item?.product_knowledge?.name ?? "-";
                      const productPath = productId
                        ? `/facility/${facilityId}/settings/product/${productId}`
                        : null;
                      return (
                        <TableRow key={d.id}>
                          <TableCell className="sticky left-0 z-10 border-r border-gray-200 bg-white shadow-[1px_0_0_0_var(--color-gray-300)]">
                            <div className="flex w-24 items-center gap-2 sm:w-56">
                              {productPath ? (
                                <a
                                  href={productPath}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    navigate(productPath);
                                  }}
                                  className="min-w-0 flex-1 font-medium text-wrap wrap-anywhere text-gray-950 underline underline-offset-2"
                                >
                                  {productName}
                                </a>
                              ) : (
                                <div className="min-w-0 flex-1 font-medium text-wrap wrap-anywhere">
                                  {productName}
                                </div>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            {d.supplied_item?.batch?.lot_number || "-"}
                          </TableCell>
                          <TableCell>
                            {d.supplied_item?.expiration_date
                              ? formatDateTime(d.supplied_item.expiration_date)
                              : "-"}
                          </TableCell>
                          <TableCell>
                            {parseFloat(d.supplied_item_quantity).toFixed(2)}{" "}
                            {d.supplied_item?.product_knowledge?.base_unit
                              ?.display ?? ""}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={SUPPLY_DELIVERY_STATUS_VARIANTS[d.status]}
                            >
                              {t(`status_${d.status}`)}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {d.supplied_item_condition && (
                              <Badge
                                variant={
                                  SUPPLY_DELIVERY_CONDITION_VARIANTS[
                                    d.supplied_item_condition
                                  ]
                                }
                              >
                                {t(`condition_${d.supplied_item_condition}`)}
                              </Badge>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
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
        </CardContent>
      </Card>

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