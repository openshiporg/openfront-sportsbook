import { MutationForm } from "./MutationForm";
import { WorkflowNote } from "./WorkflowUI";
import { approvedFields, waitingText, type OpenApproval } from "../lib/approved";

/**
 * The second half of a two-person change: every request a second person has approved gets its own card with one
 * button. The approved values travel with the card, so staff never retype them or paste a request id.
 */
export function ApprovedChanges({ title, approved, pending, what, mutation, names, describe, submitLabel, successMessage }: {
  title: string;
  approved: OpenApproval[];
  pending: OpenApproval[];
  /** Singular noun for the waiting note, e.g. "brand". */
  what: string;
  mutation: string;
  /** Values from the approved request sent back unchanged, in the order the mutation names them. */
  names: string[];
  describe: (body: any) => { title: string; detail?: string };
  submitLabel: string;
  successMessage: string;
}) {
  return <div className="grid content-start gap-3">
    {approved.map((item) => {
      const text = describe(item.requestPayload ?? {});
      return <MutationForm key={item.id} compact title={`Approved: ${text.title}`} description={text.detail} mutation={mutation} fields={approvedFields(item, names)} submitLabel={submitLabel} successMessage={successMessage} />;
    })}
    {pending.length ? <WorkflowNote title={waitingText(pending.length, what)}>{pending.map((item) => describe(item.requestPayload ?? {}).title).join(", ")}</WorkflowNote> : null}
    {!approved.length && !pending.length ? <WorkflowNote title={title}>Nothing approved yet. Once a second person approves a request, it appears here to switch on.</WorkflowNote> : null}
  </div>;
}
