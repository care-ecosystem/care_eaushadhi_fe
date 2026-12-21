import {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  memo,
  type RefObject,
} from "react";
import {
  Trash2,
  AlertCircle,
  RefreshCw,
  CloudOff,
  CircleCheck,
  PlusIcon,
} from "lucide-react";
import {
  useQuery,
  useQueryClient,
  useMutation,
  keepPreviousData,
} from "@tanstack/react-query";
import { CheckIcon, ChevronDownIcon, SearchIcon } from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Button } from "@/components/ui/button";
import {
  fieldTriggerSurface,
  triggerFocus,
} from "@/components/ui/field-trigger-styles";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select as SelectPrimitive } from "@base-ui/react/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { request } from "@/apis/query";
import { HttpMethod } from "@/apis/types";
import { useSuperBatchRequest, SuperBatchError } from "@/apis/query";
import { RowDeliveryInput, RowDeliveryBatchContext } from "@/apis";
import {
  buildChainBatch,
  chunkRows,
  extractChainResults,
} from "@/apis/chainBuilder";
import { I18NNAMESPACE, INWARD_RECORDS_PAGE_SIZE } from "@/lib/contants";
import {
  formatDateForEaushadhiAPI,
  extractGenericName,
  extractDosageFormFilter,
  formatDateTime,
  cn,
} from "@/lib/utils";
import { useInstituteMapping } from "@/contexts/InstituteMappingContext";

// ─── Error Handling Utilities (inline) ──────────────────────────────────────
interface ErrorDetail {
  reference_id: string;
  field?: string;
  message: string;
  type?: string;
}

interface SupplyDeliveryRecord {
  id: string;
  status: string;
  supplied_item_quantity: string;
  supplied_item: {
    batch: { lot_number: string };
    product_knowledge: { id: string };
  };
}

interface SupplyDeliveryListResponse {
  count: number;
  results: SupplyDeliveryRecord[];
}

interface ConsumedEntry {
  consumedUnits: number;
  supplyDeliveryIds: string[];
}

function extractErrorDetailsFromSuperBatch(results: any[]): ErrorDetail[] {
  const errors: ErrorDetail[] = [];

  results.forEach((result) => {
    if (result.status_code > 299) {
      const data = result.data as any;

      if (Array.isArray(data?.errors)) {
        data.errors.forEach((err: any) => {
          if (err.type === "validation_error" && err.msg) {
            // err.msg is an object like { quantity_received: [message] }
            Object.entries(err.msg).forEach(
              ([field, messages]: [string, any]) => {
                const fieldMessages = Array.isArray(messages)
                  ? messages
                  : [messages];
                fieldMessages.forEach((msg: string) => {
                  errors.push({
                    reference_id: result.reference_id,
                    field,
                    message: msg,
                    type: err.type,
                  });
                });
              },
            );
          } else if (err.msg && typeof err.msg === "string") {
            errors.push({
              reference_id: result.reference_id,
              message: err.msg,
              type: err.type,
            });
          }
        });
      } else if (data?.detail && typeof data.detail === "string") {
        errors.push({
          reference_id: result.reference_id,
          message: data.detail,
        });
      } else if (data?.message && typeof data.message === "string") {
        errors.push({
          reference_id: result.reference_id,
          message: data.message,
        });
      }
    }
  });

  return errors;
}

function formatErrorMessage(
  errors: ErrorDetail[],
  t: (key: string) => string,
): string {
  if (errors.length === 0) return t("supply_form_unexpected_error");

  const byRef = new Map<string, ErrorDetail[]>();
  errors.forEach((err) => {
    if (!byRef.has(err.reference_id)) {
      byRef.set(err.reference_id, []);
    }
    byRef.get(err.reference_id)!.push(err);
  });

  const messages = errors.map((e) => e.message);

  return messages.join("\n");
}

// ─── Types ─────────────────────────────────────────────────────────────────
interface ProductKnowledge {
  id: string;
  slug: string;
  name: string;
}

interface ProductMapping {
  id: string;
  eaushadhi_drug_name: string;
  eaushadhi_drug_id: string;
  product_knowledge: ProductKnowledge;
  mapping_type?: string;
  usage_count?: number;
}

interface RowItem {
  product_knowledge_id: string;
  product_knowledge_slug: string;
  product_knowledge_name: string;
  supplied_item_id: string;
  record_item_id: string;
  charge_item_category_slug: string;
  batch_number: string;
  expiry_date: string;
  is_new_batch: boolean;
  pack_size: number;
  pack_qty: number;
  quantity: string;
  accepted_pack_qty: number;
  accepted_qty_in_units: string;
  quantity_in_units: string;
  eaushadhi_drug_name?: string;
  eaushadhi_drug_id?: string;
  product_mapping_id?: string;
  suggested_base_unit_code?: string;
}

interface ItemDelivery {
  id: string;
  status: string;
  quantity_received: string;
  supply_delivery_id?: string;
  record_delivery_id?: string;
  delivery_order_id?: string;
}

interface DiscrepancyItem {
  drug_name: string;
  available_qty: number;
  accepted_qty: number;
  pack_size: number;
  supply_delivery_ids: string[];
  record_item_delivery_ids: string[];
  record_item_id?: string;
  record_item_ids?: string[];
}

interface InwardItem {
  id: string;
  drug_name: string;
  drug_id: string;
  batch_no: string;
  expiry_date: string;
  quantity_received_current: string;
  unit_pack: string;
  quantity_in_units?: string;
  warehouse_name: string;
  item_deliveries: ItemDelivery[];
}

interface Delivery {
  id: string;
  inward_record_id: string;
  delivery_order_id: string;
}

interface InwardRecord {
  meta: Record<string, any>;
  id: string;
  facility_id: string;
  inward_date: string;
  count: number;
  items: InwardItem[];
}

interface SupplierMapping {
  id: string;
  supplier_id: string;
  eaushadhi_warehouse_name: string;
  supplier_name: string;
  is_default: boolean;
}

interface InstituteMappingResponse {
  count: number;
  results: Array<{
    id: string;
    facility_id: string;
    eaushadhi_institute_id: string;
    supplier_mappings: SupplierMapping[];
  }>;
}

interface InitiateInwardFetchPayload {
  facility_id: string;
  inward_date: string;
  triggered_by: "USER";
  force_refresh: boolean;
}

interface DefaultProductMappingsResponse {
  results: ProductMapping[];
}

const EMPTY_ROW = (): RowItem => ({
  product_knowledge_id: "",
  product_knowledge_slug: "",
  product_knowledge_name: "",
  supplied_item_id: "",
  record_item_id: "",
  charge_item_category_slug: "",
  batch_number: "",
  expiry_date: "",
  is_new_batch: false,
  pack_size: 1,
  pack_qty: 1,
  quantity: "1",
  accepted_pack_qty: 1,
  accepted_qty_in_units: "1",
  quantity_in_units: "",
  eaushadhi_drug_name: "",
  eaushadhi_drug_id: "",
  product_mapping_id: "",
  suggested_base_unit_code: "",
});

function inferBaseUnitCode(drugName: string): string {
  const forms = extractDosageFormFilter(drugName);
  if (!forms) return "{count}";
  if (forms.includes("tablet")) return "{tbl}";
  if (forms.includes("drop") || forms.includes("eye")) return "[drp]";
  if (
    forms.some((f) =>
      ["injection", "infusion", "solution", "syrup", "suspension"].includes(f),
    )
  )
    return "mL";
  if (forms.some((f) => ["cream", "gel", "ointment", "powder"].includes(f)))
    return "g";
  return "{count}";
}

const DOSAGE_UNITS = [
  { code: "{tbl}", display: "tablets", system: "http://unitsofmeasure.org" },
  { code: "g", display: "gram", system: "http://unitsofmeasure.org" },
  { code: "mg", display: "milligram", system: "http://unitsofmeasure.org" },
  { code: "ug", display: "microgram", system: "http://unitsofmeasure.org" },
  { code: "mL", display: "milliliter", system: "http://unitsofmeasure.org" },
  { code: "[drp]", display: "drop", system: "http://unitsofmeasure.org" },
  {
    code: "[iU]",
    display: "international unit",
    system: "http://unitsofmeasure.org",
  },
  { code: "{count}", display: "count", system: "http://unitsofmeasure.org" },
] as const;

function toSlug(value: string, maxLength: number): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, maxLength);
}

interface ItemAvailability {
  packSize: number;
  totalUnitsAvailable: number;
  consumedUnits: number;
  availableUnits: number;
}

function consumedKey(
  productKnowledgeId: string,
  batchLotNumber: string,
): string {
  return `${productKnowledgeId}::${batchLotNumber}`;
}

function buildConsumedMap(
  records: SupplyDeliveryRecord[],
): Map<string, ConsumedEntry> {
  const map = new Map<string, ConsumedEntry>();

  for (const sd of records) {
    // entered_in_error deliveries no longer count against availability
    if (sd.status === "entered_in_error") continue;

    const key = consumedKey(
      sd.supplied_item.product_knowledge.id,
      sd.supplied_item.batch.lot_number,
    );
    const qty = parseFloat(sd.supplied_item_quantity) || 0;

    const existing = map.get(key);
    if (existing) {
      existing.consumedUnits += qty;
      existing.supplyDeliveryIds.push(sd.id);
    } else {
      map.set(key, { consumedUnits: qty, supplyDeliveryIds: [sd.id] });
    }
  }

  return map;
}

function getItemAvailability(item: InwardItem): ItemAvailability {
  const packSize = parseFloat(item.unit_pack) || 1;
  const receivedQty = parseFloat(item.quantity_received_current) || 0;

  const totalUnitsAvailable = (() => {
    const raw = item.quantity_in_units;
    const parsed =
      raw !== undefined && raw !== null && raw !== "" ? parseFloat(raw) : NaN;
    return Number.isFinite(parsed) ? parsed : receivedQty * packSize;
  })();

  const consumedUnits = item.item_deliveries.reduce((sum, delivery) => {
    if (
      delivery.status === "ACCEPTED" ||
      delivery.status === "ACCEPTED_OVERRIDE"
    ) {
      return sum + (parseFloat(delivery.quantity_received) || 0);
    }
    return sum;
  }, 0);

  return {
    packSize,
    totalUnitsAvailable,
    consumedUnits,
    availableUnits: Math.max(totalUnitsAvailable - consumedUnits, 0),
  };
}

function computeDiscrepancies(
  items: InwardItem[],
  deliveryOrderId: string,
): DiscrepancyItem[] {
  const currentRecordDeliveryId = items
    .flatMap((it) => it.item_deliveries)
    .find((d) => d.delivery_order_id === deliveryOrderId)?.record_delivery_id;

  if (!currentRecordDeliveryId) return [];

  const discrepancies: DiscrepancyItem[] = [];

  items.forEach((item) => {
    const { packSize, totalUnitsAvailable, consumedUnits } =
      getItemAvailability(item);

    if (consumedUnits > totalUnitsAvailable) {
      const activeDeliveries = item.item_deliveries.filter(
        (d) =>
          d.record_delivery_id === currentRecordDeliveryId &&
          d.status === "ACCEPTED",
      );

      if (activeDeliveries.length > 0) {
        discrepancies.push({
          drug_name: item.drug_name,
          available_qty: totalUnitsAvailable / (packSize || 1),
          accepted_qty: consumedUnits / (packSize || 1),
          pack_size: packSize,
          supply_delivery_ids: activeDeliveries.map(
            (d) => d.supply_delivery_id as string,
          ),
          record_item_delivery_ids: activeDeliveries.map((d) => d.id),
        });
      }
    }
  });

  return discrepancies;
}

function computeInputQuantityDiscrepancies(
  rows: RowItem[],
  availabilityByItemId: Map<string, ItemAvailability>,
  consumedMap: Map<string, ConsumedEntry>,
  supplyDeliveryIdToRecordItemDeliveryId: Map<string, string>,
): DiscrepancyItem[] {
  const discrepancies: DiscrepancyItem[] = [];
  const rowsByKey = new Map<string, RowItem[]>();
  rows.forEach((row) => {
    if (!row.product_knowledge_id) return;
    const key = consumedKey(row.product_knowledge_id, row.batch_number);
    if (!rowsByKey.has(key)) rowsByKey.set(key, []);
    rowsByKey.get(key)!.push(row);
  });

  rowsByKey.forEach((groupRows, key) => {
    const representativePackSize =
      availabilityByItemId.get(groupRows[0].record_item_id)?.packSize || 1;

    const totalAvailableForGroup = groupRows.reduce((sum, row) => {
      const availability = availabilityByItemId.get(row.record_item_id);
      return sum + (availability?.totalUnitsAvailable ?? 0);
    }, 0);

    const consumedEntry = consumedMap.get(key);
    const consumedUnits = consumedEntry?.consumedUnits ?? 0;
    const availableUnits = Math.max(totalAvailableForGroup - consumedUnits, 0);

    const enteredUnitsTotal = groupRows.reduce((sum, row) => {
      const availability = availabilityByItemId.get(row.record_item_id);
      const packSize = availability?.packSize || 1;
      const parsedEntered = parseFloat(row.accepted_qty_in_units);
      const entered = Number.isFinite(parsedEntered)
        ? parsedEntered
        : (row.accepted_pack_qty || 0) * packSize;
      return sum + entered;
    }, 0);

    if (enteredUnitsTotal > availableUnits) {
      const linkedSupplyDeliveryIds = consumedEntry?.supplyDeliveryIds ?? [];
      const linkedRecordItemDeliveryIds = linkedSupplyDeliveryIds
        .map((id) => supplyDeliveryIdToRecordItemDeliveryId.get(id))
        .filter((id): id is string => !!id);

      discrepancies.push({
        drug_name:
          groupRows[0].eaushadhi_drug_name ||
          groupRows[0].product_knowledge_name,
        available_qty: availableUnits / (representativePackSize || 1),
        accepted_qty: enteredUnitsTotal / (representativePackSize || 1),
        pack_size: representativePackSize,
        supply_delivery_ids: linkedSupplyDeliveryIds,
        record_item_delivery_ids: linkedRecordItemDeliveryIds,
        record_item_ids: groupRows.map((r) => r.record_item_id),
      });
    }
  });

  return discrepancies;
}

// ─── Create Product Knowledge Dialog ──────────────────────────────────────────
function CreateProductKnowledgeDialog({
  facilityId,
  eaushadhiDrugId,
  eaushadhiDrugName,
  open,
  onOpenChange,
  onCreated,
  suggestedBaseUnitCode,
}: {
  facilityId: string;
  eaushadhiDrugId: string;
  eaushadhiDrugName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (mapping: ProductMapping) => void;
  suggestedBaseUnitCode?: string;
}) {
  const { t } = useTranslation(I18NNAMESPACE);
  const [name, setName] = useState("");
  const [slugValue, setSlugValue] = useState("");
  const [categorySlug, setCategorySlug] = useState("");
  const [baseUnitCode, setBaseUnitCode] = useState("");
  const [dosageForm, setDosageForm] = useState<{
    code: string;
    display: string;
    system: string;
  } | null>(null);
  const [dosageFormSearch, setDosageFormSearch] = useState("");
  const [dosageFormSearchDebounced, setDosageFormSearchDebounced] =
    useState("");
  const [dosageFormOpen, setDosageFormOpen] = useState(false);
  const [highlightedDosageForm, setHighlightedDosageForm] = useState<
    string | undefined
  >();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Prefill or reset form when dialog opens/closes
  useEffect(() => {
    if (open) {
      const displayName = eaushadhiDrugName;
      setName(displayName);
      setSlugValue(toSlug(displayName, 25));
      setCategorySlug("");
      setBaseUnitCode(suggestedBaseUnitCode ?? "");
      setDosageForm(null);
      setDosageFormSearch("");
      setDosageFormSearchDebounced("");
      setDosageFormOpen(false);
      setErrors({});
    }
  }, [open, eaushadhiDrugName]);

  // Debounce dosage form search input like ValueSetSelect does in care_fe
  useEffect(() => {
    const timer = setTimeout(
      () => setDosageFormSearchDebounced(dosageFormSearch),
      500,
    );
    return () => clearTimeout(timer);
  }, [dosageFormSearch]);

  const { data: categoriesData } = useQuery({
    queryKey: ["resourceCategories", facilityId, "product_knowledge"],
    queryFn: () =>
      request<{
        results: Array<{ id: string; title: string; slug: string }>;
      }>(`/api/v1/facility/${facilityId}/resource_category/`, HttpMethod.GET, {
        resource_type: "product_knowledge",
      }),
    enabled: open && !!facilityId,
  });

  const categories = categoriesData?.results ?? [];

  const { data: dosageFormsData, isFetching: isDosageFormsFetching } = useQuery(
    {
      queryKey: [
        "valueSetExpand",
        "system-medication-form-codes",
        dosageFormSearchDebounced,
      ],
      queryFn: () =>
        request<{
          results: Array<{ code: string; display: string; system: string }>;
        }>(`/api/v1/valueset/expand_slug/`, HttpMethod.POST, {
          slug: "system-medication-form-codes",
          facility: facilityId,
          search: dosageFormSearchDebounced,
          count: 10,
        }),
      enabled: open && dosageFormOpen,
      placeholderData: keepPreviousData,
    },
  );

  const dosageForms = dosageFormsData?.results ?? [];
  const isDosageFormResultsStale =
    isDosageFormsFetching || dosageFormSearch !== dosageFormSearchDebounced;

  function handleNameChange(value: string) {
    setName(value);
    setSlugValue(toSlug(value, 25));
    if (errors.name) setErrors((e) => ({ ...e, name: "" }));
  }

  function validate() {
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = t("create_pk_error_name_required");
    const slug = slugValue.trim();
    if (slug.length < 5 || slug.length > 25 || !/^[a-z0-9_-]+$/.test(slug))
      next.slugValue = t("create_pk_error_slug_invalid");
    if (!categorySlug)
      next.categorySlug = t("create_pk_error_category_required");
    if (!baseUnitCode)
      next.baseUnitCode = t("create_pk_error_base_unit_required");
    if (!dosageForm)
      next.dosageForm = t("create_pk_error_dosage_form_required");
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit() {
    if (!validate()) return;
    setIsSubmitting(true);
    try {
      const baseUnit = DOSAGE_UNITS.find((u) => u.code === baseUnitCode)!;
      const pk = await request<{ id: string; slug: string; name: string }>(
        `/api/v1/product_knowledge/`,
        HttpMethod.POST,
        {
          name: name.trim(),
          slug_value: slugValue.trim(),
          product_type: "medication",
          status: "active",
          category: categorySlug,
          base_unit: baseUnit,
          facility: facilityId,
          names: [],
          storage_guidelines: [],
          definitional: {
            dosage_form: {
              code: dosageForm!.code,
              display: dosageForm!.display,
              system: dosageForm!.system,
            },
            intended_routes: [],
          },
        },
      );

      toast.success(t("create_pk_success"));
      onCreated({
        id: "",
        eaushadhi_drug_name: eaushadhiDrugName,
        eaushadhi_drug_id: eaushadhiDrugId,
        product_knowledge: pk,
      });
      onOpenChange(false);
    } catch (err: any) {
      const errorMsg = err?.message || t("create_pk_error");
      toast.error(errorMsg);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("create_pk_title")}</DialogTitle>
        </DialogHeader>

        <div className="min-w-0 space-y-4 py-2">
          <div className="space-y-1">
            <Label htmlFor="pk-name">
              {t("create_pk_field_name")}{" "}
              <span className="text-red-500">*</span>
            </Label>
            <Input
              id="pk-name"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              className="h-9 text-sm"
            />
            {errors.name && (
              <p className="text-xs text-red-500">{errors.name}</p>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="pk-slug">
              {t("create_pk_field_slug")}{" "}
              <span className="text-red-500">*</span>
            </Label>
            <Input
              id="pk-slug"
              value={slugValue}
              onChange={(e) => {
                const v = e.target.value
                  .toLowerCase()
                  .replace(/[^a-z0-9_-]/g, "");
                setSlugValue(v);
                if (errors.slugValue)
                  setErrors((err) => ({ ...err, slugValue: "" }));
              }}
              className="h-9 text-sm"
            />
            <p className="text-xs text-gray-500">{t("create_pk_slug_hint")}</p>
            {errors.slugValue && (
              <p className="text-xs text-red-500">{errors.slugValue}</p>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="pk-category">
              {t("create_pk_field_category")}{" "}
              <span className="text-red-500">*</span>
            </Label>
            <Select
              value={categorySlug}
              onValueChange={(v) => {
                setCategorySlug(v);
                if (errors.categorySlug)
                  setErrors((err) => ({ ...err, categorySlug: "" }));
              }}
            >
              <SelectTrigger id="pk-category" className="h-9 text-sm w-full">
                <SelectValue placeholder={t("create_pk_select_category")} />
              </SelectTrigger>
              <SelectContent>
                {categories.length === 0 && (
                  <div className="py-3 text-center text-xs text-gray-500">
                    {t("create_pk_no_categories")}
                  </div>
                )}
                {categories.map((cat) => (
                  <SelectItem key={cat.slug} value={cat.slug}>
                    {cat.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.categorySlug && (
              <p className="text-xs text-red-500">{errors.categorySlug}</p>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="pk-base-unit">
              {t("create_pk_field_base_unit")}{" "}
              <span className="text-red-500">*</span>
            </Label>
            <Select
              value={baseUnitCode}
              onValueChange={(v) => {
                setBaseUnitCode(v);
                if (errors.baseUnitCode)
                  setErrors((err) => ({ ...err, baseUnitCode: "" }));
              }}
            >
              <SelectTrigger id="pk-base-unit" className="h-9 text-sm w-full">
                <SelectValue placeholder={t("create_pk_select_base_unit")} />
              </SelectTrigger>
              <SelectContent>
                {DOSAGE_UNITS.map((unit) => (
                  <SelectItem key={unit.code} value={unit.code}>
                    {unit.display}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.baseUnitCode && (
              <p className="text-xs text-red-500">{errors.baseUnitCode}</p>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="pk-dosage-form">
              {t("create_pk_field_dosage_form")}{" "}
              <span className="text-red-500">*</span>
            </Label>
            <Popover
              open={dosageFormOpen}
              onOpenChange={(o: boolean) => {
                setDosageFormOpen(o);
                setHighlightedDosageForm(o ? dosageForm?.code : undefined);
                if (!o) setDosageFormSearch("");
              }}
            >
              <PopoverTrigger asChild>
                <button
                  type="button"
                  id="pk-dosage-form"
                  role="combobox"
                  aria-expanded={dosageFormOpen}
                  className={cn(
                    fieldTriggerSurface,
                    triggerFocus,
                    "flex min-h-9 w-full min-w-0 items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-[color,box-shadow]",
                  )}
                >
                  <span
                    className={cn(
                      "min-w-0 flex-1 whitespace-normal wrap-break-word",
                      !dosageForm && "text-placeholder-foreground",
                    )}
                  >
                    {dosageForm
                      ? `${dosageForm.display} (${dosageForm.code})`
                      : t("create_pk_select_dosage_form")}
                  </span>
                  <ChevronDownIcon className="text-muted-foreground pointer-events-none size-4 shrink-0" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                sideOffset={4}
                className="z-50 w-(--anchor-width) gap-0 rounded-md border border-gray-200 bg-white p-0 text-gray-950 shadow-md"
              >
                <div className="relative border-b border-gray-200 p-1">
                  <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-500" />
                  <Input
                    autoFocus
                    className="h-8 border-0 pl-8 text-sm shadow-none focus:border-0 focus:ring-0"
                    placeholder={t("create_pk_select_dosage_form")}
                    value={dosageFormSearch}
                    onChange={(e) => setDosageFormSearch(e.target.value)}
                  />
                </div>
                <div className="max-h-48 overflow-y-auto p-1">
                  {isDosageFormResultsStale && (
                    <div className="py-2 px-2 text-xs text-gray-500">
                      {t("create_pk_dosage_form_loading")}
                    </div>
                  )}
                  {!isDosageFormResultsStale && dosageForms.length === 0 && (
                    <div className="py-2 px-2 text-xs text-gray-500">
                      {t("create_pk_no_dosage_forms")}
                    </div>
                  )}
                  {!isDosageFormResultsStale &&
                    dosageForms.map((form) => (
                      <button
                        type="button"
                        key={form.code}
                        role="option"
                        aria-selected={form.code === dosageForm?.code}
                        onMouseEnter={() => setHighlightedDosageForm(form.code)}
                        onFocus={() => setHighlightedDosageForm(form.code)}
                        className={cn(
                          "relative block w-full cursor-default rounded-sm py-1.5 pl-2 pr-8 text-left text-sm outline-hidden",
                          form.code === highlightedDosageForm &&
                            "bg-accent text-accent-foreground",
                        )}
                        onClick={() => {
                          setDosageForm({
                            code: form.code,
                            display: form.display,
                            system: form.system,
                          });
                          setDosageFormOpen(false);
                          setDosageFormSearch("");
                          if (errors.dosageForm)
                            setErrors((err) => ({ ...err, dosageForm: "" }));
                        }}
                      >
                        {form.display} ({form.code})
                        {form.code === dosageForm?.code && (
                          <span className="pointer-events-none absolute right-2 top-1/2 flex size-4 -translate-y-1/2 items-center justify-center">
                            <CheckIcon className="size-4" />
                          </span>
                        )}
                      </button>
                    ))}
                </div>
              </PopoverContent>
            </Popover>
            {errors.dosageForm && (
              <p className="text-xs text-red-500">{errors.dosageForm}</p>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            {t("supply_form_cancel")}
          </Button>
          <Button type="button" onClick={handleSubmit} disabled={isSubmitting}>
            {isSubmitting ? t("supply_form_saving") : t("create_pk_submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Product Mapping Selector with Lazy Search ──────────────────────────────
function ProductMappingSelector({
  facilityId,
  eaushadhiDrugId,
  eaushadhiDrugName,
  value,
  selectedLabel,
  isLoading,
  onSelect,
  suggestedBaseUnitCode,
  autofillMapping,
}: {
  facilityId: string;
  eaushadhiDrugId: string;
  eaushadhiDrugName: string;
  value: string;
  selectedLabel?: string;
  isLoading: boolean;
  onSelect: (mapping: ProductMapping) => void;
  suggestedBaseUnitCode?: string;
  autofillMapping?: ProductMapping;
}) {
  const { t } = useTranslation(I18NNAMESPACE);
  const { meta } = useInstituteMapping();
  const queryClient = useQueryClient();
  const [isOpen, setIsOpen] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);

  const mappingsQueryKey = [
    "productMappingsSearch",
    facilityId,
    eaushadhiDrugId,
  ];

  const mappingsQueryFn = useCallback(
    () =>
      request<{ results: ProductMapping[]; can_create: boolean }>(
        `/api/care_eaushadhi/product-mappings/search/`,
        HttpMethod.GET,
        { facility_id: facilityId, eaushadhi_drug_id: eaushadhiDrugId },
      ),
    [facilityId, eaushadhiDrugId],
  );

  const { data: mappingsData, isFetching: isSearching } = useQuery({
    queryKey: mappingsQueryKey,
    queryFn: mappingsQueryFn,
    enabled: !!eaushadhiDrugId && isOpen,
    staleTime: 5 * 60 * 1000,
  });

  const searchResults = mappingsData?.results ?? [];
  const canCreate = mappingsData?.can_create ?? false;

  // Initialize with autofill mapping if available
  useEffect(() => {
    if (
      autofillMapping &&
      eaushadhiDrugId === autofillMapping.eaushadhi_drug_id &&
      !value
    ) {
      onSelect(autofillMapping);
    }
  }, [autofillMapping, eaushadhiDrugId, value, onSelect]);

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
  };

  return (
    <>
      <Select
        value={value || undefined}
        onValueChange={(mappingId) => {
          const mapping = searchResults.find((m) => m.id === mappingId);
          if (mapping) {
            onSelect(mapping);
            setIsOpen(false);
          }
        }}
        open={isOpen}
        onOpenChange={handleOpenChange}
        disabled={isLoading || !eaushadhiDrugId}
      >
        <SelectTrigger size="sm" className="w-full">
          <SelectValue
            placeholder={
              !eaushadhiDrugId
                ? t("supply_form_no_drug_selected")
                : isSearching
                  ? t("supply_form_loading")
                  : t("supply_form_select_product")
            }
          >
            {value
              ? selectedLabel || t("supply_form_select_product")
              : undefined}
          </SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" className="w-(--anchor-width)">
          {!isSearching && searchResults.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-4 px-2">
              <p className="text-xs text-gray-500">
                {t("supply_form_no_products_found")}
              </p>
            </div>
          )}
          {!isSearching &&
            (() => {
              const imported = searchResults.filter(
                (m) => m.mapping_type === "BULK_IMPORT",
              );
              const suggestions = searchResults
                .filter((m) => m.mapping_type !== "BULK_IMPORT")
                .sort((a, b) => (b.usage_count ?? 0) - (a.usage_count ?? 0));

              const renderGroup = (
                label: string,
                items: typeof searchResults,
              ) =>
                items.length > 0 && (
                  <SelectGroup key={label}>
                    <SelectLabel className="text-xs text-gray-400 font-medium px-2 py-1">
                      {label}
                    </SelectLabel>
                    {items.map((mapping) => (
                      <SelectPrimitive.Item
                        key={mapping.id}
                        value={mapping.id}
                        className="focus:bg-gray-100 focus:text-gray-900 relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 whitespace-normal wrap-break-word"
                      >
                        <span className="absolute right-2 flex size-3.5 items-center justify-center">
                          <SelectPrimitive.ItemIndicator>
                            <svg
                              className="size-4"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={2}
                            >
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          </SelectPrimitive.ItemIndicator>
                        </span>
                        <SelectPrimitive.ItemText>
                          {mapping.product_knowledge.name}
                        </SelectPrimitive.ItemText>
                        {(mapping.usage_count ?? 0) > 0 && (
                          <span className="ml-auto shrink-0 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500 tabular-nums">
                            {mapping.usage_count}&nbsp;{t("times")}
                          </span>
                        )}
                      </SelectPrimitive.Item>
                    ))}
                  </SelectGroup>
                );

              return (
                <>
                  {renderGroup(
                    t("supply_form_product_group_imported"),
                    imported,
                  )}
                  {renderGroup(
                    t("supply_form_product_group_suggestions"),
                    suggestions,
                  )}
                </>
              );
            })()}
          {!isSearching &&
            canCreate &&
            (meta?.allow_creating_product_knowledge ?? false) && (
              <div className="flex flex-col items-center gap-2 py-2 px-2 border-t mt-1">
                <Button
                  variant="primary"
                  size="default"
                  type="button"
                  className="w-full"
                  onClick={(e) => {
                    e.preventDefault();
                    setIsOpen(false);
                    setCreateDialogOpen(true);
                  }}
                >
                  <PlusIcon className="h-4 w-4" />
                  {t("supply_form_create_product_knowledge")}
                </Button>
              </div>
            )}
        </SelectContent>
      </Select>

      <CreateProductKnowledgeDialog
        facilityId={facilityId}
        eaushadhiDrugId={eaushadhiDrugId}
        eaushadhiDrugName={eaushadhiDrugName}
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        suggestedBaseUnitCode={suggestedBaseUnitCode}
        onCreated={async (mapping) => {
          const refreshed = await queryClient.fetchQuery({
            queryKey: mappingsQueryKey,
            queryFn: mappingsQueryFn,
          });
          const realMapping = refreshed?.results?.find(
            (m) => m.product_knowledge.id === mapping.product_knowledge.id,
          );
          if (realMapping) onSelect(realMapping);
        }}
      />
    </>
  );
}

function getGridTemplateColumns(
  allowUpdatingQuantity: boolean,
  allowDeletingInward: boolean,
): string {
  const cols = ["minmax(280px, 1fr)", "150px", "150px", "96px", "96px"];
  if (allowUpdatingQuantity) cols.push("128px");
  cols.push("128px");
  if (allowDeletingInward) cols.push("64px");
  return cols.join(" ");
}

function getMinTableWidth(
  allowUpdatingQuantity: boolean,
  allowDeletingInward: boolean,
): number {
  let total = 280 + 150 + 150 + 96 + 96;
  if (allowUpdatingQuantity) total += 128;
  total += 128;
  if (allowDeletingInward) total += 64;
  return total;
}

// ─── Delivery Row ──────────────────────────────────────────────────────────

function DeliveryRowCellsImpl({
  facilityId,
  row,
  updateRow,
  removeRow,
  allowDeletingInward,
  allowUpdatingQuantity,
  autofillMapping,
}: {
  facilityId: string;
  row: RowItem;
  updateRow: (id: string, updated: RowItem) => void;
  removeRow: (id: string) => void;
  allowDeletingInward: boolean;
  allowUpdatingQuantity: boolean;
  autofillMapping?: ProductMapping;
  suggestedBaseUnitCode?: string;
}) {
  const { t } = useTranslation(I18NNAMESPACE);
  const queryClient = useQueryClient();

  const onChange = useCallback(
    (updated: RowItem) => updateRow(row.record_item_id, updated),
    [updateRow, row.record_item_id],
  );

  const onRemove = useCallback(
    () => removeRow(row.record_item_id),
    [removeRow, row.record_item_id],
  );

  const set = useCallback(
    (field: keyof RowItem, value: unknown) =>
      onChange({ ...row, [field]: value } as RowItem),
    [row, onChange],
  );

  const handleSelectMapping = (mapping: ProductMapping) => {
    queryClient.removeQueries({
      queryKey: ["products-autofill", facilityId, mapping.product_knowledge.id],
    });
    onChange({
      ...row,
      product_knowledge_id: mapping.product_knowledge.id,
      product_knowledge_slug: mapping.product_knowledge.slug,
      product_knowledge_name: mapping.product_knowledge.name,
      product_mapping_id: mapping.id,
    });
  };

  return (
    <>
      <div className="px-2 py-2 overflow-hidden border-r border-gray-100">
        <div className="flex flex-col gap-1">
          <ProductMappingSelector
            facilityId={facilityId}
            eaushadhiDrugId={row.eaushadhi_drug_id || ""}
            eaushadhiDrugName={row.eaushadhi_drug_name || ""}
            value={row.product_mapping_id || ""}
            selectedLabel={row.product_knowledge_name}
            isLoading={false}
            onSelect={handleSelectMapping}
            suggestedBaseUnitCode={row.suggested_base_unit_code}
            autofillMapping={autofillMapping}
          />
          {row.eaushadhi_drug_name && (
            <span className="text-xs text-gray-500 wrap-break-word">
              {t("supply_form_eaushadhi_prefix")} {row.eaushadhi_drug_name}
            </span>
          )}
        </div>
      </div>
      <div className="px-2 py-2 border-r border-gray-100">
        <Input
          type="text"
          value={row.batch_number}
          onChange={(e) => set("batch_number", e.target.value)}
          className="h-9 text-xs w-full"
          disabled
        />
      </div>
      <div className="px-2 py-2 border-r border-gray-100">
        <Input
          type="text"
          value={row.expiry_date ? formatDateTime(row.expiry_date) : ""}
          readOnly
          className="h-9 text-xs w-full"
          disabled
        />
      </div>
      <div className="px-2 py-2 border-r border-gray-100">
        <Input
          type="number"
          min={1}
          value={row.pack_size}
          onChange={(e) => {
            const pack_size = parseInt(e.target.value) || 1;
            onChange({
              ...row,
              pack_size,
              quantity: String(pack_size * (row.pack_qty || 1)),
              accepted_qty_in_units: String(
                pack_size * (row.accepted_pack_qty || 0),
              ),
            });
          }}
          className="h-9 text-xs w-full"
          disabled
        />
      </div>
      <div className="px-2 py-2 border-r border-gray-100">
        <Input
          type="number"
          min={1}
          value={row.pack_qty}
          onChange={(e) => {
            const pack_qty = parseInt(e.target.value) || 1;
            onChange({
              ...row,
              pack_qty,
              quantity: String((row.pack_size || 1) * pack_qty),
            });
          }}
          className="h-9 text-xs w-full"
          disabled
        />
      </div>
      {allowUpdatingQuantity && (
        <div className="px-2 py-2 border-r border-gray-100">
          <Input
            type="number"
            min={0}
            value={row.accepted_pack_qty}
            onChange={(e) => {
              const accepted_pack_qty = parseInt(e.target.value) || 0;
              onChange({
                ...row,
                accepted_pack_qty,
                accepted_qty_in_units: String(
                  (row.pack_size || 1) * accepted_pack_qty,
                ),
              });
            }}
            className="h-9 text-xs w-full"
            disabled={!allowUpdatingQuantity}
          />
        </div>
      )}
      <div
        className={`px-2 py-2 ${allowDeletingInward ? "border-r border-gray-100" : ""}`}
      >
        <div className="flex flex-col gap-1">
          <Input
            type="number"
            value={row.accepted_qty_in_units}
            className="h-9 text-xs bg-gray-100 text-gray-600 w-full"
            disabled
          />
          {row.quantity_in_units && (
            <span className="text-xs text-gray-500 truncate">
              {t("supply_form_original_qty")} {row.quantity_in_units}
            </span>
          )}
        </div>
      </div>
      {allowDeletingInward && (
        <div className="p-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onRemove}
            aria-label={t("remove")}
            title={t("remove")}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      )}
    </>
  );
}

const DeliveryRowCells = memo(DeliveryRowCellsImpl, (prev, next) => {
  return (
    prev.row === next.row &&
    prev.autofillMapping === next.autofillMapping &&
    prev.allowDeletingInward === next.allowDeletingInward &&
    prev.allowUpdatingQuantity === next.allowUpdatingQuantity &&
    prev.updateRow === next.updateRow &&
    prev.removeRow === next.removeRow
  );
});

// ─── Main Form ─────────────────────────────────────────────────────────────
export default function AddSupplyDeliveryForm({
  facilityId,
  deliveryOrderId,
  destination,
  supplierId,
  onSuccess,
  supplyDeliveriesCount,
  inwardRecordId: propInwardRecordId,
  inwardDate: propInwardDate,
}: {
  facilityId: string;
  deliveryOrderId: string;
  destination: string;
  supplierId?: string;
  onSuccess: () => void;
  supplyDeliveriesCount: number;
  inwardRecordId?: string;
  inwardDate?: string;
}) {
  const { t } = useTranslation(I18NNAMESPACE);
  const queryClient = useQueryClient();
  const { meta } = useInstituteMapping();
  const [rows, setRows] = useState<RowItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [prefillError, setPrefillError] = useState<string>("");
  const [discrepancies, setDiscrepancies] = useState<DiscrepancyItem[]>([]);
  const [isMarkingErrors, setIsMarkingErrors] = useState(false);
  const [isMarkingAccepted, setIsMarkingAccepted] = useState(false);
  const [urlInwardRecordId, setUrlInwardRecordId] = useState<string>("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("inward_record_id");
    if (id) setUrlInwardRecordId(id);
  }, []);

  const inwardRecordId = urlInwardRecordId || propInwardRecordId;

  const getRecordDeliveryIdFromUrl = (): string | null => {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    return params.get("record_delivery_id");
  };

  const addRecordDeliveryIdToUrl = (recordDeliveryId: string): void => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    params.set("record_delivery_id", recordDeliveryId);
    window.history.replaceState(
      {},
      "",
      `${window.location.pathname}?${params.toString()}`,
    );
  };

  const recordDeliveryId = useRef<string | null>(getRecordDeliveryIdFromUrl());

  const updateRow = useCallback((id: string, updated: RowItem) => {
    setRows((prev) => prev.map((r) => (r.record_item_id === id ? updated : r)));
  }, []);

  const removeRow = useCallback((id: string) => {
    setRows((prev) => prev.filter((r) => r.record_item_id !== id));
  }, []);

  // Step 1: Fetch institute mappings to get supplier warehouse name
  const { data: instituteMappings, isFetched: instituteMappingsFetched } =
    useQuery({
      queryKey: ["instituteMappings", facilityId],
      queryFn: () =>
        request<InstituteMappingResponse>(
          `/api/care_eaushadhi/institute-mappings/`,
          HttpMethod.GET,
          {
            facility_id: facilityId,
          },
        ),
      enabled: !!facilityId,
    });

  const { data: supplyDeliveriesData } = useQuery({
    queryKey: ["supplyDeliveriesForOrder", deliveryOrderId, facilityId],
    queryFn: () =>
      request<SupplyDeliveryListResponse>(
        `/api/v1/supply_delivery/`,
        HttpMethod.GET,
        {
          order: deliveryOrderId,
          facility: facilityId,
          ordering: "created_date",
          limit: 1000,
        },
      ),
    enabled: !!deliveryOrderId && !!facilityId,
  });

  const consumedMap = useMemo(
    () => buildConsumedMap(supplyDeliveriesData?.results ?? []),
    [supplyDeliveriesData],
  );

  const supplierWarehouseName = useMemo(() => {
    if (!supplierId || !instituteMappings?.results?.[0]) return null;

    const mappingResult = instituteMappings.results[0];
    const supplierMapping = mappingResult.supplier_mappings.find(
      (sm) => sm.supplier_id === supplierId,
    );

    return supplierMapping?.eaushadhi_warehouse_name || null;
  }, [supplierId, instituteMappings]);

  const [allInwardItems, setAllInwardItems] = useState<InwardItem[]>([]);
  const [inwardRecordMeta, setInwardRecordMeta] = useState<{
    id: string;
    facility_id: string;
    inward_date: string;
    sync_status: string;
    items_initial_count: number;
    items_current_count: number;
    deliveries: Delivery[];
  } | null>(null);
  const [paginationInProgress, setPaginationInProgress] = useState(false);
  const initializationRef = useRef(false);
  const paginationCancelledRef = useRef(false);

  const fetchAllInwardRecordPages = useCallback(async () => {
    if (!inwardRecordId) return;

    try {
      // Reset cancel flag
      paginationCancelledRef.current = false;

      let allItems: InwardItem[] = [];
      let offset = 0;
      let totalCount = 0;
      let isFirstPage = true;

      do {
        // Check if cancelled
        if (paginationCancelledRef.current) {
          setPaginationInProgress(false);
          return;
        }

        // Fetch current page
        const pageResponse = await request<InwardRecord>(
          `/api/care_eaushadhi/inward-records/${inwardRecordId}/`,
          HttpMethod.GET,
          {
            limit: INWARD_RECORDS_PAGE_SIZE,
            offset: offset,
            warehouse_name: supplierWarehouseName || undefined,
          },
        );

        if (!pageResponse) {
          setPaginationInProgress(false);
          return;
        }

        if (isFirstPage) {
          setInwardRecordMeta({
            id: pageResponse.id,
            facility_id: pageResponse.facility_id,
            inward_date: pageResponse.inward_date,
            sync_status: "FETCHED",
            items_initial_count: pageResponse.count,
            items_current_count: pageResponse.count,
            deliveries: [],
          });
          totalCount = pageResponse.count;
          isFirstPage = false;
        }

        if (pageResponse.items && pageResponse.items.length > 0) {
          allItems = [...allItems, ...pageResponse.items];
        }

        setAllInwardItems([...allItems]);

        offset += INWARD_RECORDS_PAGE_SIZE;
      } while (offset < totalCount);

      setPaginationInProgress(false);
    } catch (err) {
      console.error("Error fetching inward record pages:", err);
      setPaginationInProgress(false);
    }
  }, [inwardRecordId, supplierWarehouseName]);

  const handleCancel = useCallback(() => {
    paginationCancelledRef.current = true;
    setPaginationInProgress(false);
    setRows([]);
    setAllInwardItems([]);
    setInwardRecordMeta(null);
    initializationRef.current = false;
  }, []);

  useEffect(() => {
    if (initializationRef.current) return;
    if (!instituteMappingsFetched) return;

    if (
      inwardRecordId &&
      !paginationInProgress &&
      allInwardItems.length === 0
    ) {
      initializationRef.current = true;
      setPaginationInProgress(true);
      fetchAllInwardRecordPages().finally(() => {});
    }
  }, [inwardRecordId, instituteMappingsFetched, fetchAllInwardRecordPages]);

  const inwardRecord = useMemo(() => {
    if (!inwardRecordMeta) return null;
    return {
      ...inwardRecordMeta,
      items: allInwardItems,
    };
  }, [inwardRecordMeta, allInwardItems]);

  const { data: defaultMappingsData, isLoading: isLoadingDefaultMappings } =
    useQuery({
      queryKey: ["defaultProductMappings", inwardRecordId],
      queryFn: () =>
        request<DefaultProductMappingsResponse>(
          `/api/care_eaushadhi/product-mappings/default-mapping/`,
          HttpMethod.GET,
          {
            inward_record_id: inwardRecordId,
          },
        ),
      enabled: !!inwardRecordId,
    });

  // Create a map for quick lookup of autofill mappings by eaushadhi_drug_id
  const autofillMappingsMap = useMemo(() => {
    const map = new Map<string, ProductMapping>();
    if (paginationInProgress) return map;
    if (defaultMappingsData?.results) {
      defaultMappingsData.results.forEach((mapping) => {
        map.set(mapping.eaushadhi_drug_id, mapping);
      });
    }
    return map;
  }, [defaultMappingsData, paginationInProgress]);

  const itemAvailabilityMap = useMemo(() => {
    const map = new Map<string, ItemAvailability>();
    allInwardItems.forEach((item) => {
      map.set(item.id, getItemAvailability(item));
    });
    return map;
  }, [allInwardItems]);

  const supplyDeliveryIdToRecordItemDeliveryId = useMemo(() => {
    const map = new Map<string, string>();
    allInwardItems.forEach((item) => {
      item.item_deliveries.forEach((delivery) => {
        if (delivery.supply_delivery_id) {
          map.set(delivery.supply_delivery_id, delivery.id);
        }
      });
    });
    return map;
  }, [allInwardItems]);

  const deliveryInwardRecordIdMapping = useMemo<Delivery | undefined>(() => {
    if (!inwardRecordId) return undefined;
    const match = allInwardItems
      .flatMap((item) => item.item_deliveries)
      .find((d) => d.delivery_order_id === deliveryOrderId);
    if (!match?.record_delivery_id) return undefined;
    return {
      id: match.record_delivery_id,
      inward_record_id: inwardRecordId,
      delivery_order_id: deliveryOrderId,
    };
  }, [allInwardItems, deliveryOrderId, inwardRecordId]);

  useEffect(() => {
    if (deliveryInwardRecordIdMapping) {
      recordDeliveryId.current = deliveryInwardRecordIdMapping.id;
    }
  }, [deliveryInwardRecordIdMapping]);

  const inwardDate = propInwardDate || inwardRecord?.inward_date || "";

  useEffect(() => {
    if (!inwardRecord?.items || inwardRecord.items.length === 0) return;
    if (isLoadingDefaultMappings) return;

    try {
      const filteredItems = inwardRecord.items;

      const newRows = filteredItems
        .map((item) => {
          const expiryDate = item.expiry_date
            ? item.expiry_date.split("T")[0]
            : "";
          const { packSize, availableUnits } = getItemAvailability(item);
          const availableQty =
            packSize > 0 ? availableUnits / packSize : availableUnits;

          const row = {
            ...EMPTY_ROW(),
            record_item_id: item.id,
            product_knowledge_name: extractGenericName(item.drug_name),
            batch_number: item.batch_no,
            expiry_date: expiryDate,
            pack_size: packSize,
            pack_qty: availableQty,
            quantity: String(availableQty),
            accepted_pack_qty: availableQty,
            accepted_qty_in_units: String(availableUnits),
            quantity_in_units: String(availableUnits),
            eaushadhi_drug_name: item.drug_name,
            eaushadhi_drug_id: item.drug_id,
            is_new_batch: true,
            suggested_base_unit_code: inferBaseUnitCode(item.drug_name),
          } as RowItem;

          const cachedMapping = autofillMappingsMap.get(item.drug_id);
          if (cachedMapping) {
            row.product_knowledge_id = cachedMapping.product_knowledge.id;
            row.product_knowledge_slug = cachedMapping.product_knowledge.slug;
            row.product_knowledge_name = cachedMapping.product_knowledge.name;
            row.product_mapping_id = cachedMapping.id;
          }

          return row;
        })
        .filter((row): row is RowItem => row !== null && row.pack_qty > 0);

      setRows(newRows);
      setPrefillError("");
    } catch (err: any) {
      const errorMsg = err?.message || t("supply_form_prefill_error");

      setPrefillError(errorMsg);
    }
  }, [
    inwardRecord,
    supplierWarehouseName,
    deliveryOrderId,
    t,
    autofillMappingsMap,
    isLoadingDefaultMappings,
  ]);

  const { mutateAsync: runSuperBatch } = useSuperBatchRequest();

  // Initiate inward fetch API
  const { mutateAsync: initiateInwardFetch, isPending: isFetching } =
    useMutation({
      mutationFn: (forceRefresh: boolean) => {
        if (!inwardDate) {
          return Promise.reject(new Error("Inward date is required"));
        }
        return request<unknown>(
          "/api/care_eaushadhi/initiate-inward-fetch/",
          HttpMethod.POST,
          {
            facility_id: facilityId,
            inward_date: formatDateForEaushadhiAPI(inwardDate),
            triggered_by: "USER",
            force_refresh: forceRefresh,
          } satisfies InitiateInwardFetchPayload,
        );
      },
    });

  const recordDeliveries = async (payload: {
    inward_record_id: string;
    facility_id: string;
    delivery_order_id: string;
  }) => {
    const existingId = getRecordDeliveryIdFromUrl();
    if (existingId) {
      return { id: existingId };
    }

    try {
      const response = await request<{ id: string }>(
        `/api/care_eaushadhi/record-deliveries/`,
        HttpMethod.POST,
        payload,
      );

      addRecordDeliveryIdToUrl(response.id);

      return response;
    } catch (err: any) {
      // Handle 409 - might already be cached in URL
      const is409 =
        err.status === 409 ||
        err.statusCode === 409 ||
        (err.message && err.message.includes("409"));
      if (is409) {
        // Try to get from URL params as fallback
        const cachedId = getRecordDeliveryIdFromUrl();
        if (cachedId) {
          return { id: cachedId };
        }
        toast.error(
          "This delivery order is already linked elsewhere. Please use a different delivery order.",
        );
      }
      throw err;
    }
  };

  async function saveRows(
    rowsToSave: RowItem[],
    statusOverrides?: Map<string, "ACCEPTED_OVERRIDE" | "SOURCE_REVERSED">,
  ) {
    if (
      inwardRecordId &&
      deliveryInwardRecordIdMapping === undefined &&
      !recordDeliveryId.current
    ) {
      const response = await recordDeliveries({
        inward_record_id: inwardRecordId,
        facility_id: facilityId,
        delivery_order_id: deliveryOrderId,
      });
      recordDeliveryId.current = response.id;
    }

    if (!recordDeliveryId.current) {
      throw new Error(t("supply_form_missing_record_delivery_ref"));
    }

    const deliveryInputs: RowDeliveryInput[] = rowsToSave.map((row) => ({
      productKnowledgeId: row.product_knowledge_id,
      productKnowledgeSlug: row.product_knowledge_slug,
      productKnowledgeName: row.product_knowledge_name,
      chargeItemCategorySlug: row.charge_item_category_slug,
      batchNumber: row.batch_number,
      expiryDate: row.expiry_date,
      packSize: row.pack_size,
      packQty: row.accepted_pack_qty,
      quantity: row.accepted_qty_in_units,
      purchasePrice: "0",
      recordItemId: row.record_item_id,
      existingProductId: row.supplied_item_id || undefined,
      isNewBatch: row.is_new_batch,
      deliveryStatus: statusOverrides?.get(row.record_item_id) ?? "ACCEPTED",
    }));

    const chunks = chunkRows(deliveryInputs);

    const ctx: RowDeliveryBatchContext = {
      facilityId,
      destination,
      deliveryOrderId,
      recordDeliveryId: recordDeliveryId.current,
    };

    for (const chunk of chunks) {
      const payload = buildChainBatch(chunk, ctx);
      const results = await runSuperBatch(payload);
      const chainResults = extractChainResults(results);

      for (const result of chainResults) {
        if (result.errors.length > 0) {
          throw new Error(
            `Chain ${result.chainId} failed: ${result.errors.join("; ")}`,
          );
        }
      }

      const overridePatches: Promise<unknown>[] = [];
      chunk.forEach((input, chainIdx) => {
        const overrideStatus = input.deliveryStatus;
        if (!overrideStatus || overrideStatus === "ACCEPTED") return;

        const chainResult = chainResults.find((r) => r.chainId === chainIdx);
        const inwardItemId = chainResult?.inwardItemId;
        const supplyDeliveryId = chainResult?.supplyDeliveryId;

        if (inwardItemId) {
          overridePatches.push(
            request(
              `/api/care_eaushadhi/record-item-deliveries/${inwardItemId}/`,
              HttpMethod.PATCH,
              { status: overrideStatus },
            ),
          );
        } else {
          console.warn(
            `saveRows: could not resolve inwardItemId for chain ${chainIdx} to apply status override "${overrideStatus}"`,
          );
        }

        if (overrideStatus === "SOURCE_REVERSED") {
          if (supplyDeliveryId) {
            overridePatches.push(
              request(
                `/api/v1/supply_delivery/${supplyDeliveryId}/`,
                HttpMethod.PATCH,
                { status: "entered_in_error" },
              ),
            );
          } else {
            console.warn(
              `saveRows: could not resolve supplyDeliveryId for chain ${chainIdx} to mark supply_delivery as entered_in_error`,
            );
          }
        }
      });

      if (overridePatches.length > 0) {
        await Promise.all(overridePatches);
      }
    }
  }

  function reportSaveError(err: unknown) {
    if (err instanceof SuperBatchError) {
      const errorDetails = extractErrorDetailsFromSuperBatch(err.results);

      if (errorDetails.length > 0) {
        const errorMessage = formatErrorMessage(errorDetails, t);
        toast.error(errorMessage);
      } else {
        const firstFailed = err.failed?.[0];
        toast.error(
          `Failed: ${
            (firstFailed?.data as any)?.detail ??
            firstFailed?.status_code ??
            t("supply_form_unexpected_error")
          }`,
        );
      }

      console.error("SuperBatchError details:", {
        results: err.results,
        failed: err.failed,
        status: err.status,
      });
    } else if (err instanceof Error) {
      toast.error(err.message);
    } else {
      console.error(err);
      toast.error(t("supply_form_unexpected_error"));
    }
  }

  async function handleMarkDiscrepanciesAsError() {
    const inputOnly = discrepancies.filter((d) => !!d.record_item_ids?.length);

    const allSupplyDeliveryIds = discrepancies.flatMap(
      (d) => d.supply_delivery_ids,
    );
    const allRecordItemDeliveryIds = discrepancies.flatMap(
      (d) => d.record_item_delivery_ids,
    );

    if (
      allSupplyDeliveryIds.length === 0 &&
      allRecordItemDeliveryIds.length === 0 &&
      inputOnly.length === 0
    ) {
      setDiscrepancies([]);
      return;
    }

    setIsMarkingErrors(true);
    try {
      if (
        allSupplyDeliveryIds.length > 0 ||
        allRecordItemDeliveryIds.length > 0
      ) {
        await Promise.all([
          ...allSupplyDeliveryIds.map((id) =>
            request(`/api/v1/supply_delivery/${id}/`, HttpMethod.PATCH, {
              status: "entered_in_error",
            }),
          ),
          ...allRecordItemDeliveryIds.map((id) =>
            request(
              `/api/care_eaushadhi/record-item-deliveries/${id}/`,
              HttpMethod.PATCH,
              { status: "SOURCE_REVERSED" },
            ),
          ),
        ]);
      }

      if (inputOnly.length > 0) {
        const overrideMap = new Map<string, "SOURCE_REVERSED">();
        inputOnly.forEach((d) => {
          d.record_item_ids?.forEach((id) =>
            overrideMap.set(id, "SOURCE_REVERSED"),
          );
        });
        await saveRows(rows, overrideMap);
      }

      toast.success(t("supply_form_marked_as_error_success"));
      setDiscrepancies([]);

      await queryClient.invalidateQueries({
        queryKey: ["supplyDeliveriesForOrder", deliveryOrderId, facilityId],
      });

      if (inputOnly.length > 0) {
        setRows([]);
        onSuccess();
      }
    } catch (err) {
      reportSaveError(err);
      toast.error(t("supply_form_marked_as_error_failure"));
    } finally {
      setIsMarkingErrors(false);
    }
  }

  async function handleMarkDiscrepanciesAsAccepted() {
    const inputOnly = discrepancies.filter((d) => !!d.record_item_ids?.length);

    const allSupplyDeliveryIds = discrepancies.flatMap(
      (d) => d.supply_delivery_ids,
    );
    const allRecordItemDeliveryIds = discrepancies.flatMap(
      (d) => d.record_item_delivery_ids,
    );

    if (
      allSupplyDeliveryIds.length === 0 &&
      allRecordItemDeliveryIds.length === 0 &&
      inputOnly.length === 0
    ) {
      setDiscrepancies([]);
      return;
    }

    setIsMarkingAccepted(true);
    try {
      if (allRecordItemDeliveryIds.length > 0) {
        await Promise.all(
          allRecordItemDeliveryIds.map((id) =>
            request(
              `/api/care_eaushadhi/record-item-deliveries/${id}/`,
              HttpMethod.PATCH,
              { status: "ACCEPTED_OVERRIDE" },
            ),
          ),
        );
      }

      if (inputOnly.length > 0) {
        const overrideMap = new Map<string, "ACCEPTED_OVERRIDE">();
        inputOnly.forEach((d) => {
          d.record_item_ids?.forEach((id) =>
            overrideMap.set(id, "ACCEPTED_OVERRIDE"),
          );
        });
        await saveRows(rows, overrideMap);
      }

      toast.success(t("supply_form_marked_as_accepted_success"));
      setDiscrepancies([]);

      await queryClient.invalidateQueries({
        queryKey: ["supplyDeliveriesForOrder", deliveryOrderId, facilityId],
      });

      if (inputOnly.length > 0) {
        setRows([]);
        onSuccess();
      }
    } catch (err) {
      reportSaveError(err);
      toast.error(t("supply_form_marked_as_accepted_failure"));
    } finally {
      setIsMarkingAccepted(false);
    }
  }

  function validate(): boolean {
    for (const [i, row] of rows.entries()) {
      const n = i + 1;
      if (!row.product_knowledge_slug) {
        toast.error(t("supply_form_row_select_product", { n }));
        return false;
      }
      if (!row.batch_number) {
        toast.error(t("supply_form_row_batch_required", { n }));
        return false;
      }
      if (!row.expiry_date) {
        toast.error(t("supply_form_row_expiry_required", { n }));
        return false;
      }
    }
    return true;
  }

  async function handleSave() {
    if (rows.length === 0) {
      toast.error(t("supply_form_add_one_item"));
      return;
    }

    if (!validate()) return;

    const historicalDiscrepancies = computeDiscrepancies(
      allInwardItems,
      deliveryOrderId,
    );
    const inputDiscrepancies = computeInputQuantityDiscrepancies(
      rows,
      itemAvailabilityMap,
      consumedMap,
      supplyDeliveryIdToRecordItemDeliveryId,
    );
    const preSaveDiscrepancies = [
      ...historicalDiscrepancies,
      ...inputDiscrepancies,
    ];
    if (preSaveDiscrepancies.length > 0) {
      setDiscrepancies(preSaveDiscrepancies);
      toast.error(t("supply_form_discrepancy_title"));
      return;
    }

    setIsProcessing(true);

    try {
      await saveRows(rows);
      await queryClient.invalidateQueries({
        queryKey: ["supplyDeliveriesForOrder", deliveryOrderId, facilityId],
      });

      toast.success(t("supply_form_save_success"));
      setRows([]);
      onSuccess();
    } catch (err) {
      reportSaveError(err);
    } finally {
      setIsProcessing(false);
    }
  }

  if (prefillError) {
    return (
      <div className="border border-red-200 bg-red-50 rounded-lg p-4 flex gap-3">
        <AlertCircle className="size-5 text-red-600 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-medium text-red-900">
            {t("supply_form_prefill_error_title")}
          </p>
          <p className="text-sm text-red-700 mt-1">{prefillError}</p>
        </div>
      </div>
    );
  }

  if (rows.length === 0) {
    const allConsumed = supplyDeliveriesCount > 0;
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        {allConsumed ? (
          <CircleCheck className="size-8 text-green-500" />
        ) : (
          <CloudOff className="size-8 text-gray-400" />
        )}
        <p className="text-sm font-medium text-gray-700">
          {allConsumed
            ? t("supply_form_all_items_added")
            : t("supply_form_no_items_from_eaushadhi")}
        </p>
        <p className="text-xs text-gray-500">
          {allConsumed
            ? t("supply_form_all_items_desc")
            : t("supply_form_no_items_desc")}
        </p>
        <Button
          variant="outline"
          onClick={async () => {
            try {
              await initiateInwardFetch(true);
              toast.success(t("supply_form_refresh_success"));

              setAllInwardItems([]);
              setInwardRecordMeta(null);
              setPaginationInProgress(true);
              initializationRef.current = false;

              fetchAllInwardRecordPages().finally(() => {});
            } catch (err: any) {
              const errorMsg = err?.message || t("supply_form_refresh_error");
              toast.error(errorMsg);
            }

            setPaginationInProgress(false);
          }}
          disabled={isFetching || !inwardDate}
          className="flex items-center gap-2"
        >
          <RefreshCw className={`size-4 ${isFetching ? "animate-spin" : ""}`} />
          {isFetching
            ? t("supply_form_refreshing")
            : allConsumed
              ? t("supply_form_check_new_items")
              : t("supply_form_retry_sync")}
        </Button>
      </div>
    );
  }

  return (
    <VirtualizedDeliveryTable
      rows={rows}
      facilityId={facilityId}
      updateRow={updateRow}
      removeRow={removeRow}
      allowDeletingInward={meta?.allow_deleting_inward_after_fetch ?? false}
      allowUpdatingQuantity={
        meta?.allow_updating_quantity_after_received ?? false
      }
      autofillMappingsMap={autofillMappingsMap}
      isProcessing={isProcessing}
      paginationInProgress={paginationInProgress}
      onCancel={handleCancel}
      onSave={handleSave}
      t={t}
      discrepancies={discrepancies}
      setDiscrepancies={setDiscrepancies}
      isMarkingErrors={isMarkingErrors}
      isMarkingAccepted={isMarkingAccepted}
      onMarkDiscrepanciesAsAccepted={handleMarkDiscrepanciesAsAccepted}
      onMarkDiscrepanciesAsError={handleMarkDiscrepanciesAsError}
    />
  );
}

// ─── Page-scroll virtualization ────────────────────────────────────────────
// The rows are virtualized against where the table sits in the viewport
// rather than against a particular scroll container. Scroll events are
// caught from every element (capture phase), so this works whichever element
// scrolls the page (the window, or a layout container in the host app)
// without relying on any of the host app's markup or class names.

const ROW_ESTIMATE_PX = 76;
const IS_SCROLLING_RESET_MS = 150;

/** How far the anchor's top edge has scrolled above the top of the viewport. */
function scrolledPastTop(anchor: Element): number {
  return Math.max(0, -anchor.getBoundingClientRect().top);
}

function usePageScrollVirtualizer(
  count: number,
  anchorRef: RefObject<HTMLDivElement | null>,
) {
  // The element (or window) that last scrolled the page around the table;
  // used when the virtualizer needs to correct the scroll position.
  const pageScrollerRef = useRef<Element | Window | null>(null);

  return useVirtualizer<HTMLDivElement, Element>({
    count,
    estimateSize: () => ROW_ESTIMATE_PX,
    overscan: 10,
    getScrollElement: () => anchorRef.current,

    // The visible area is the viewport.
    observeElementRect: (_instance, cb) => {
      const update = () =>
        cb({ width: window.innerWidth, height: window.innerHeight });
      update();
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    },

    // The scroll offset is how far the table has moved above the viewport.
    observeElementOffset: (instance, cb) => {
      const anchor = instance.scrollElement;
      if (!anchor) return;

      let resetTimer: number | undefined;
      const report = (isScrolling: boolean) =>
        cb(scrolledPastTop(anchor), isScrolling);

      const onScroll = (event: Event) => {
        const target = event.target;
        let scroller: Element | Window | null = null;
        if (target === document) scroller = window;
        else if (target instanceof Element && target.contains(anchor))
          scroller = target;
        // Ignore scrolling that does not move the table (e.g. a dropdown list)
        if (!scroller) return;

        pageScrollerRef.current = scroller;
        report(true);
        window.clearTimeout(resetTimer);
        resetTimer = window.setTimeout(
          () => report(false),
          IS_SCROLLING_RESET_MS,
        );
      };
      const onResize = () => report(false);

      report(false);
      document.addEventListener("scroll", onScroll, {
        capture: true,
        passive: true,
      });
      window.addEventListener("resize", onResize);
      return () => {
        document.removeEventListener("scroll", onScroll, { capture: true });
        window.removeEventListener("resize", onResize);
        window.clearTimeout(resetTimer);
      };
    },

    // Called to keep the view steady when rows above it are re-measured:
    // scroll whatever scrolls the page by the difference.
    scrollToFn: (offset, { adjustments = 0, behavior }, instance) => {
      const anchor = instance.scrollElement;
      const scroller = pageScrollerRef.current;
      if (!anchor || !scroller) return;
      const delta = offset + adjustments + anchor.getBoundingClientRect().top;
      if (delta !== 0) scroller.scrollBy({ top: delta, behavior });
    },
  });
}

// ─── Virtualized Table (CSS-grid based — header and rows share one layout) ─
function VirtualizedDeliveryTable({
  rows,
  facilityId,
  updateRow,
  removeRow,
  allowDeletingInward,
  allowUpdatingQuantity,
  autofillMappingsMap,
  isProcessing,
  paginationInProgress,
  onCancel,
  onSave,
  t,
  discrepancies,
  setDiscrepancies,
  isMarkingErrors,
  isMarkingAccepted,
  onMarkDiscrepanciesAsAccepted,
  onMarkDiscrepanciesAsError,
}: {
  rows: RowItem[];
  facilityId: string;
  updateRow: (id: string, updated: RowItem) => void;
  removeRow: (id: string) => void;
  allowDeletingInward: boolean;
  allowUpdatingQuantity: boolean;
  autofillMappingsMap: Map<string, ProductMapping>;
  isProcessing: boolean;
  paginationInProgress: boolean;
  onCancel: () => void;
  onSave: () => void;
  t: TFunction<typeof I18NNAMESPACE>;
  discrepancies: DiscrepancyItem[];
  setDiscrepancies: (d: DiscrepancyItem[]) => void;
  isMarkingErrors: boolean;
  isMarkingAccepted: boolean;
  onMarkDiscrepanciesAsAccepted: () => void;
  onMarkDiscrepanciesAsError: () => void;
}) {
  const rowsContainerRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = usePageScrollVirtualizer(
    rows.length,
    rowsContainerRef,
  );

  const gridTemplateColumns = getGridTemplateColumns(
    allowUpdatingQuantity,
    allowDeletingInward,
  );
  const minTableWidth = getMinTableWidth(
    allowUpdatingQuantity,
    allowDeletingInward,
  );

  return (
    <div className="space-y-4" style={{ scrollbarGutter: "stable" }}>
      {/* Horizontal scroll only; vertical scrolling is left to the page. */}
      <div className="rounded-md border border-gray-200 overflow-x-auto overflow-y-hidden bg-white shadow-sm">
        <div
          className="bg-gray-50 border-b border-gray-200 text-sm"
          style={{ minWidth: `${minTableWidth}px`, width: "100%" }}
        >
          <div className="grid" style={{ gridTemplateColumns }}>
            <div className="px-3 py-2 text-left text-sm font-semibold text-gray-700 border-r border-gray-200">
              {t("supply_form_col_product")}
            </div>
            <div className="px-3 py-2 text-left text-sm font-semibold text-gray-700 border-r border-gray-200">
              {t("supply_form_col_batch")}
            </div>
            <div className="px-3 py-2 text-left text-sm font-semibold text-gray-700 border-r border-gray-200">
              {t("supply_form_col_expiry")}
            </div>
            <div className="px-3 py-2 text-left text-sm font-semibold text-gray-700 border-r border-gray-200">
              {t("supply_form_col_pack_size")}
            </div>
            <div className="px-3 py-2 text-left text-sm font-semibold text-gray-700 border-r border-gray-200">
              {t("supply_form_col_pack_qty")}
            </div>
            {allowUpdatingQuantity && (
              <div className="px-3 py-2 text-left text-sm font-semibold text-gray-700 border-r border-gray-200">
                {t("supply_form_col_accepted_pack_qty")}
              </div>
            )}
            <div
              className={`px-3 py-2 text-left text-sm font-semibold text-gray-700 ${
                allowDeletingInward ? "border-r border-gray-200" : ""
              }`}
            >
              {t("supply_form_col_qty_in_units")}
            </div>
            {allowDeletingInward && (
              <div className="px-3 py-2 text-left text-sm font-semibold text-gray-700">
                {t("supply_form_col_actions")}
              </div>
            )}
          </div>
        </div>

        <div
          ref={rowsContainerRef}
          style={{ minWidth: `${minTableWidth}px`, width: "100%" }}
        >
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              position: "relative",
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const row = rows[virtualRow.index];
              return (
                <div
                  key={row.record_item_id}
                  ref={rowVirtualizer.measureElement}
                  data-index={virtualRow.index}
                  className="grid items-start hover:bg-gray-50/40 border-b border-gray-100"
                  style={{
                    gridTemplateColumns,
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                >
                  <DeliveryRowCells
                    facilityId={facilityId}
                    row={row}
                    updateRow={updateRow}
                    removeRow={removeRow}
                    allowDeletingInward={allowDeletingInward}
                    allowUpdatingQuantity={allowUpdatingQuantity}
                    autofillMapping={autofillMappingsMap.get(
                      row.eaushadhi_drug_id || "",
                    )}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end">
        <div className="flex gap-2">
          <Button variant="outline" onClick={onCancel} disabled={isProcessing}>
            {t("supply_form_cancel")}
          </Button>

          <Button
            onClick={onSave}
            disabled={
              isProcessing || paginationInProgress || discrepancies.length > 0
            }
          >
            {isProcessing
              ? t("supply_form_saving")
              : paginationInProgress
                ? t("supply_form_loading_items")
                : t("supply_form_save")}
          </Button>
        </div>
      </div>

      <Dialog
        open={discrepancies.length > 0}
        onOpenChange={(open) => {
          if (!open) setDiscrepancies([]);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertCircle className="size-5" />
              {t("supply_form_discrepancy_title")}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-600">
            {t("supply_form_discrepancy_desc")}
          </p>
          <div className="overflow-x-auto rounded-md border border-gray-200">
            <table className="w-full text-sm border-collapse">
              <thead className="bg-gray-50">
                <tr className="divide-x divide-gray-200">
                  <th className="px-3 py-2 text-left font-semibold text-gray-700">
                    {t("supply_form_col_product")}
                  </th>
                  <th className="px-3 py-2 text-left font-semibold text-gray-700 w-36">
                    {t("supply_form_discrepancy_available_qty")}
                  </th>
                  <th className="px-3 py-2 text-left font-semibold text-gray-700 w-36">
                    {t("supply_form_discrepancy_accepted_qty")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {discrepancies.map((item, i) => (
                  <tr key={i} className="divide-x divide-gray-100">
                    <td className="px-3 py-2 font-medium text-gray-800">
                      {item.drug_name}
                    </td>
                    <td className="px-3 py-2 text-gray-600">
                      {item.available_qty * item.pack_size}
                    </td>
                    <td className="px-3 py-2 text-gray-600 font-medium">
                      {item.accepted_qty * item.pack_size}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={onMarkDiscrepanciesAsAccepted}
              disabled={isMarkingErrors || isMarkingAccepted}
            >
              {isMarkingAccepted
                ? t("supply_form_marking_accepted")
                : t("supply_form_discrepancy_accept")}
            </Button>
            <Button
              variant="destructive"
              onClick={onMarkDiscrepanciesAsError}
              disabled={isMarkingErrors || isMarkingAccepted}
            >
              {isMarkingErrors
                ? t("supply_form_marking_error")
                : t("supply_form_discrepancy_mark_error")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
