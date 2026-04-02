export type SessionGroup = {
  id: string;
  name: string;
  code: string;
  role: string;
};

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  groups: SessionGroup[];
  activeGroup: SessionGroup | null;
};

export type BoardSummary = {
  id: string;
  slug: string;
  title: string;
  group_id: string;
  creator_user_id: string | null;
  updated_at: number | null;
  created_at: number;
  note_count: number;
  well_count: number;
  didnt_count: number;
  action_count: number;
  open_action_count: number;
  completed_action_count: number;
  carried_action_count: number;
};
