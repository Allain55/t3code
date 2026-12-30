import { useGT } from "gt-react";
import { NotebookPenIcon } from "lucide-react";

import { Button } from "../components/ui/button";

/** The reply selection's action that adds each selected line to the thread's notes as a to-do. */
export function AddToNotesButton(props: { readonly onClick: () => void }) {
  const gt = useGT();
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      aria-label={gt`Add to notes as to-dos`}
      onClick={props.onClick}
    >
      <NotebookPenIcon aria-hidden="true" />
      {gt`Add to notes`}
    </Button>
  );
}
