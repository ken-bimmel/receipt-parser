// MUI theme: follows the system light/dark setting, system font, 44px touch
// targets and 16px inputs so iOS does not zoom on focus (MR-2, MR-8).
import { createTheme } from '@mui/material/styles';

export const TAP = 44;
/** Items become a table at WIDE; the photo sits beside them at XWIDE. */
export const WIDE = '@media (min-width: 720px)';
export const XWIDE = '@media (min-width: 900px)';

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'media' },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: '#0b6bcb', contrastText: '#fff' },
        error: { main: '#c62828' },
        success: { main: '#1b7f3b' },
        background: { default: '#f6f7f9', paper: '#fff' },
        text: { primary: '#1b1f24', secondary: '#5d6673' },
        divider: '#d5dae1',
      },
    },
    dark: {
      palette: {
        primary: { main: '#4da3ff', contrastText: '#08111c' },
        error: { main: '#ff6b6b' },
        success: { main: '#5dd183' },
        background: { default: '#111418', paper: '#1b2027' },
        text: { primary: '#e8ebef', secondary: '#98a2b0' },
        divider: '#333b46',
      },
    },
  },
  typography: {
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    h1: { fontSize: '1.4rem', fontWeight: 700, margin: 0 },
    h2: { fontSize: '1.1rem', fontWeight: 700, margin: '1.5rem 0 .5rem' },
    button: { textTransform: 'none', fontSize: '1rem' },
  },
  shape: { borderRadius: 8 },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        // highlight colours for cells to check and cells edited by hand
        ':root': { '--flag': '#fff1c2', '--flag-line': '#e0b100' },
        '@media (prefers-color-scheme: dark)': { ':root': { '--flag': '#4a3d10', '--flag-line': '#a88a1a' } },
        body: { padding: 'env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)' },
        '#app': { maxWidth: '72rem', margin: '0 auto', padding: 12, outline: 'none' },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          minHeight: TAP,
          variants: [
            // secondary buttons: a quiet border on the panel colour
            { props: { variant: 'outlined', color: 'inherit' }, style: { borderColor: 'var(--mui-palette-divider)', backgroundColor: 'var(--mui-palette-background-paper)' } },
            { props: { size: 'small' }, style: { fontSize: '.9rem' } },
          ],
        },
      },
    },
    MuiDialogTitle: { styleOverrides: { root: { fontSize: '1.1rem', fontWeight: 700 } } },
    MuiIconButton: { styleOverrides: { root: { minWidth: TAP, minHeight: TAP } } },
    MuiCheckbox: { styleOverrides: { root: { padding: 10 } } },
    MuiRadio: { styleOverrides: { root: { padding: 10 } } },
    MuiMenuItem: { styleOverrides: { root: { minHeight: TAP } } },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiOutlinedInput: { styleOverrides: { root: { minHeight: TAP, fontSize: 16, backgroundColor: 'var(--mui-palette-background-paper)' } } },
  },
});
