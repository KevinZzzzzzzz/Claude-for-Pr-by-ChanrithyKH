import type { Project } from "../api/types";

export interface StageProps {
  project: Project;
  setProject: (p: Project) => void;
  id: string;
  withBusy: <T>(fn: () => Promise<T>) => Promise<T | undefined>;
  busy: boolean;
  selectedCutId?: string;
  setSelectedCutId: (id?: string) => void;
  selectedGraphicId?: string;
  setSelectedGraphicId: (id?: string) => void;
}
