export type A2UIComponentType =
  | 'Column'
  | 'Row'
  | 'Card'
  | 'Divider'
  | 'Spacer'
  | 'Text'
  | 'Badge'
  | 'Stat'
  | 'ProgressBar'
  | 'TextField'
  | 'Toggle'
  | 'Slider'
  | 'ChipGroup'
  | 'Button'
  | 'ListItem'
  | 'FileItem'
  | 'Image'
  | 'ImageStrip'
  | 'PhotoRow'
  | 'RouteMap';

export interface A2UIActionBinding {
  name: string;
  payload?: Record<string, unknown>;
}

export interface A2UIComponentNode {
  id: string;
  component: A2UIComponentType;
  [key: string]: unknown;
}

export interface A2UICreateSurfaceMessage {
  createSurface: {
    surfaceId: string;
    catalogId?: string;
    rootId?: string;
  };
}

export interface A2UIUpdateComponentsMessage {
  updateComponents: {
    surfaceId: string;
    rootId?: string;
    components: A2UIComponentNode[];
  };
}

export interface A2UIUpdateDataModelMessage {
  updateDataModel: {
    surfaceId: string;
    path?: string;
    value: unknown;
  };
}

export interface A2UIDeleteSurfaceMessage {
  deleteSurface: {
    surfaceId: string;
  };
}

export type A2UIMessage =
  | A2UICreateSurfaceMessage
  | A2UIUpdateComponentsMessage
  | A2UIUpdateDataModelMessage
  | A2UIDeleteSurfaceMessage;

export interface A2UISurface {
  surfaceId: string;
  catalogId: string;
  rootId?: string;
  components: Record<string, A2UIComponentNode>;
  dataModel: Record<string, unknown>;
  lastUpdated: number;
}

export interface A2UIUserAction {
  action: {
    surfaceId: string;
    name: string;
    context: Record<string, unknown>;
    timestamp: number;
  };
}
