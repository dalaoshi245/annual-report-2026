import { createRoot } from 'react-dom/client';
import './fonts.css';
import './styles.css';
import './poster.css';
import { App } from './App';

// 字体必须先就位再量度排版；App 内部会等它完成后再渲染海报
createRoot(document.getElementById('root')!).render(<App />);
