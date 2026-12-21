import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { useAppNavigate } from "@/hooks/useAppNavigate";
import { useKeyboardShortcut } from "@/hooks/useKeyboardShortcut";
import { useTranslation } from "react-i18next";
import { I18NNAMESPACE } from "@/lib/contants";
import { DownloadIcon } from "lucide-react";

interface Props {
  facilityId: string;
  locationId: string;
}

export default function EAusdhadhiTriggerButton({
  facilityId,
  locationId,
}: Props) {
  const navigate = useAppNavigate();
  const { t } = useTranslation(I18NNAMESPACE);

  const goToFetch = () =>
    navigate(
      `/facility/${facilityId}/locations/${locationId}/eaushadhi/delivery/create`,
    );

  useKeyboardShortcut("f", goToFetch);

  return (
    <Button
      variant="outline_primary"
      onClick={goToFetch}
      className="flex items-center gap-2"
    >
      <DownloadIcon />
      {t("fetch_from_eaushadhi")}
      <Kbd>F</Kbd>
    </Button>
  );
}
