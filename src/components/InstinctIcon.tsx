import { createElement, type SVGProps } from 'react';
const iconDefinitions = {
  "home": {
    "label": "Home",
    "nodes": [
      {
        "tag": "path",
        "attrs": {
          "d": "M4.5 10.5 10.8 5a1.8 1.8 0 0 1 2.4 0l6.3 5.5V18a2 2 0 0 1-2 2h-3v-6h-5v6h-3a2 2 0 0 1-2-2z"
        }
      }
    ]
  },
  "search": {
    "label": "Search",
    "nodes": [
      {
        "tag": "path",
        "attrs": {
          "d": "M10 4.5h2a5.5 5.5 0 0 1 5.5 5.5v2a5.5 5.5 0 0 1-5.5 5.5h-2A5.5 5.5 0 0 1 4.5 12v-2A5.5 5.5 0 0 1 10 4.5ZM16.5 16.5l4 4"
        }
      }
    ]
  },
  "library": {
    "label": "Library",
    "nodes": [
      {
        "tag": "path",
        "attrs": {
          "d": "M12 6.5C9.5 4.8 6.5 4.4 3.5 5.5V18c3-1.1 6-.7 8.5 1 2.5-1.7 5.5-2.1 8.5-1V5.5C17.5 4.4 14.5 4.8 12 6.5Zm0 0V19"
        }
      }
    ]
  },
  "activity": {
    "label": "Activity",
    "nodes": [
      {
        "tag": "circle",
        "attrs": {
          "cx": 5,
          "cy": 8,
          "r": 1,
          "fill": "currentColor",
          "stroke": "none"
        }
      },
      {
        "tag": "circle",
        "attrs": {
          "cx": 5,
          "cy": 16,
          "r": 1,
          "fill": "currentColor",
          "stroke": "none"
        }
      },
      {
        "tag": "path",
        "attrs": {
          "d": "M10 8h9M10 16h7"
        }
      }
    ]
  },
  "analytics": {
    "label": "Analytics",
    "nodes": [
      {
        "tag": "path",
        "attrs": {
          "d": "M5 19v-6M12 19V5M19 19v-9"
        }
      }
    ]
  },
  "profile": {
    "label": "Profile",
    "nodes": [
      {
        "tag": "circle",
        "attrs": {
          "cx": 12,
          "cy": 7.5,
          "r": 3.5
        }
      },
      {
        "tag": "path",
        "attrs": {
          "d": "M4.5 20v-1.2c0-3.2 3.2-4.8 7.5-4.8s7.5 1.6 7.5 4.8V20"
        }
      }
    ]
  },
  "create": {
    "label": "Create",
    "nodes": [
      {
        "tag": "path",
        "attrs": {
          "d": "M12 5v14M5 12h14"
        }
      }
    ]
  },
  "saved": {
    "label": "Saved",
    "nodes": [
      {
        "tag": "path",
        "attrs": {
          "d": "M6 20V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v14l-6-4z"
        }
      }
    ]
  },
  "calendar": {
    "label": "Calendar",
    "nodes": [
      {
        "tag": "rect",
        "attrs": {
          "x": 4,
          "y": 5,
          "width": 16,
          "height": 15,
          "rx": 2
        }
      },
      {
        "tag": "path",
        "attrs": {
          "d": "M8 3v4M16 3v4M4 10h16M8 14h2M14 14h2"
        }
      }
    ]
  },
  "settings": {
    "label": "Settings",
    "nodes": [
      {
        "tag": "path",
        "attrs": {
          "d": "M4 7h6M16 7h4M4 17h3M13 17h7"
        }
      },
      {
        "tag": "circle",
        "attrs": {
          "cx": 13,
          "cy": 7,
          "r": 3
        }
      },
      {
        "tag": "circle",
        "attrs": {
          "cx": 10,
          "cy": 17,
          "r": 3
        }
      }
    ]
  },
  "notes": {
    "label": "Notes",
    "nodes": [
      {
        "tag": "path",
        "attrs": {
          "d": "M6 4h9l4 4v12H6V4ZM9 11h7M9 15h5"
        }
      }
    ]
  },
  "chat": {
    "label": "Chat",
    "nodes": [
      {
        "tag": "path",
        "attrs": {
          "d": "M7 4.5h10a3 3 0 0 1 3 3V14a3 3 0 0 1-3 3h-6l-5.5 3v-3.4A3 3 0 0 1 4 14V7.5a3 3 0 0 1 3-3ZM8 9h8M8 13h5"
        }
      }
    ]
  }
} as const;
export type InstinctIconName = keyof typeof iconDefinitions;
export type InstinctIconProps = Omit<SVGProps<SVGSVGElement>, 'children'> & { name: InstinctIconName; size?: number; label?: string };
/** Approved Instinct icon family. Render inline so currentColor follows the parent. */
export function InstinctIcon({ name, size = 24, label, ...props }: InstinctIconProps) {
  return <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" focusable="false" {...props} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    {iconDefinitions[name].nodes.map((node, index) => createElement(node.tag, { ...node.attrs, key: index }))}
  </svg>;
}
