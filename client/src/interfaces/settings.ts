import { SettingType } from "@/settings/enums";

export interface SettingOption {
  title: string;
  value: any;
}

export interface Setting {
  title?: string;
  desc?: string;
  type: SettingType;
  options?: SettingOption[];
  inactive?: () => boolean;
  action: (arg0?: any) => any;
  state: (() => any) | null;
  button_text?: () => string;
  defaultAction?: () => void;
  show_if?: () => boolean;
  experimental?: boolean;
  new?: boolean;
  // SettingType.textinput: what the empty field shows.
  placeholder?: string;
  // SettingType.textinput: masked, and emptied once saved (a token).
  secret?: boolean;
  // SettingType.range: the slider's bounds and how its value is printed. A
  // `default` is marked on the track and gets a Reset button.
  range?: { min: number; max: number; step: number; default?: number; format?: (value: number) => string };
  // Hold the settings modal see-through while the control is held, so the page
  // behind it can be judged live (utils/settingsPeek.ts).
  peek?: boolean;
  // A small in-row preview under the control, for when the page behind has
  // nothing to show.
  preview?: "tiles";
}

export interface SettingGroup {
  title?: string;
  desc?: string;
  // Extra words the settings search finds this pane by.
  keywords?: string;
  settings: Setting[];
  show_if?: () => boolean;
  experimental?: boolean;
  icon?: string;
  // Called when the pane's rows come on screen: for settings the server holds
  // and nothing else has fetched.
  onShow?: () => void;
}

export interface SettingCategory {
  title: string;
  groups: SettingGroup[];
  show_if?: () => boolean;
}
