import React, { useState, useEffect, useRef } from 'react';
import { 
  FileText, 
  Upload, 
  MessageSquare, 
  Moon, 
  Sun, 
  Trash2, 
  ChevronRight, 
  ChevronLeft,
  Sparkles, 
  BookOpen, 
  Eye, 
  HelpCircle, 
  Loader2, 
  Send,
  Plus,
  Compass,
  FileQuestion,
  Layers,
  Search,
  Check,
  PanelLeftClose,
  PanelLeftOpen
} from 'lucide-react';

// Theme management utility
const THEME_KEY = 'io-notebook-theme';

export default function App() {
  // Application States
  const [theme, setTheme] = useState('dark');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [documents, setDocuments] = useState([]);
  const [selectedDocId, setSelectedDocId] = useState(null);
  const [activeTab, setActiveTab] = useState('preview'); // 'preview' | 'text' | 'guide'
  const [isLoadingPdf, setIsLoadingPdf] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  
  // Custom API Key (optional fallback, empty by default)
  const [customApiKey, setCustomApiKey] = useState('');
  const [showApiSettings, setShowApiSettings] = useState(false);

  // Chatbot States
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'model',
      text: "Hi! I'm your Google I/O-inspired AI Notebook. Upload one or multiple PDFs in the sidebar, and I'll help you extract insights, summarize papers, or quiz you on key concepts. What are we studying today?",
      timestamp: new Date()
    }
  ]);
  const [inputMessage, setInputMessage] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  
  // PDF Text Extractor Library State
  const [pdfjsLoaded, setPdfjsLoaded] = useState(false);
  
  // Chat viewport ref for autoscroll
  const chatEndRef = useRef(null);
  const fileInputRef = useRef(null);

  // Load Theme
  useEffect(() => {
    const savedTheme = localStorage.getItem(THEME_KEY) || 'dark';
    setTheme(savedTheme);
    if (savedTheme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, []);

  // Toggle Theme
  const toggleTheme = () => {
    const newTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(newTheme);
    localStorage.setItem(THEME_KEY, newTheme);
    if (newTheme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  };

  // Dynamically load PDF.js CDN
  useEffect(() => {
    if (window.pdfjsLib) {
      setPdfjsLoaded(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.min.js';
    script.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.worker.js';
      setPdfjsLoaded(true);
    };
    document.head.appendChild(script);
  }, []);

  // Auto-scroll chat to bottom
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isGenerating]);

  // Selected document tracker
  const selectedDoc = documents.find(d => d.id === selectedDocId);

  // Handle PDF file upload and text extraction
  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    if (!pdfjsLoaded) {
      alert("PDF processing library is still loading. Please try again in a moment.");
      return;
    }

    setIsLoadingPdf(true);

    for (const file of files) {
      if (file.type !== 'application/pdf') {
        alert(`File "${file.name}" is not a PDF. Please upload valid PDFs.`);
        continue;
      }

      try {
        const fileUrl = URL.createObjectURL(file);
        const arrayBuffer = await file.arrayBuffer();
        
        // Extract Text using PDF.js
        const loadingTask = window.pdfjsLib.getDocument({ data: arrayBuffer });
        const pdf = await loadingTask.promise;
        let extractedText = '';
        const numPages = pdf.numPages;

        for (let pageNum = 1; pageNum <= numPages; pageNum++) {
          const page = await pdf.getPage(pageNum);
          const textContent = await page.getTextContent();
          const pageText = textContent.items.map(item => item.str).join(' ');
          extractedText += `--- Page ${pageNum} ---\n${pageText}\n\n`;
        }

        const newDoc = {
          id: crypto.randomUUID(),
          name: file.name,
          size: (file.size / (1024 * 1024)).toFixed(2) + ' MB',
          pages: numPages,
          text: extractedText,
          url: fileUrl,
          uploadTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };

        setDocuments(prev => {
          const updated = [...prev, newDoc];
          // Auto-select if first document
          if (updated.length === 1) {
            setSelectedDocId(newDoc.id);
          }
          return updated;
        });

        // Push a systems notification message to the chatbot history
        setMessages(prev => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: 'system',
            text: `Successfully uploaded and parsed "${file.name}" (${numPages} pages). You can now ask queries about this file.`,
            timestamp: new Date()
          }
        ]);

      } catch (err) {
        console.error("Error parsing PDF: ", err);
        alert(`Failed to extract text from ${file.name}.`);
      }
    }

    setIsLoadingPdf(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Remove a document
  const deleteDocument = (id, e) => {
    e.stopPropagation();
    setDocuments(prev => {
      const filtered = prev.filter(d => d.id !== id);
      if (selectedDocId === id) {
        setSelectedDocId(filtered.length > 0 ? filtered[0].id : null);
      }
      return filtered;
    });
  };

  // Exponential backoff Gemini API Caller
  const callGeminiAPI = async (prompt, systemInstruction = "") => {
    const apiKey = customApiKey || ""; // Safe injection zone
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`;

    const payload = {
      contents: [
        {
          parts: [{ text: prompt }]
        }
      ]
    };

    if (systemInstruction) {
      payload.systemInstruction = {
        parts: [{ text: systemInstruction }]
      };
    }

    const maxRetries = 5;
    let delay = 1000;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        });

        if (response.ok) {
          const result = await response.json();
          const generatedText = result.candidates?.[0]?.content?.parts?.[0]?.text;
          if (generatedText) {
            return generatedText;
          }
          throw new Error("No text content returned from Gemini API");
        } else {
          const errorData = await response.json().catch(() => ({}));
          console.warn(`Attempt ${attempt + 1} failed: ${response.status}`, errorData);
          if (response.status === 403 || response.status === 400) {
            // Bad config or forbidden, fast-fail unless we want to retry anyway
            if (errorData.error?.message?.includes("API key")) {
              throw new Error("Invalid API key. Please check your system configuration or provide a valid Google Gemini API key in the API Settings gear.");
            }
          }
        }
      } catch (err) {
        if (attempt === maxRetries - 1) {
          throw err;
        }
      }
      // Wait for exponential backoff delay before retrying (1s, 2s, 4s, 8s, 16s)
      await new Promise(resolve => setTimeout(resolve, delay));
      delay *= 2;
    }
    throw new Error("Max API connection retries exceeded. Please try again later.");
  };

  // Core Chatbot Submission Handlers
  const handleSendMessage = async (customPrompt = "") => {
    const textToSend = customPrompt || inputMessage;
    if (!textToSend.trim() || isGenerating) return;

    // Build user message
    const userMsg = {
      id: crypto.randomUUID(),
      role: 'user',
      text: textToSend,
      timestamp: new Date()
    };

    setMessages(prev => [...prev, userMsg]);
    setInputMessage('');
    setIsGenerating(true);

    try {
      // Craft context from current selection or all documents
      let context = "";
      if (selectedDoc) {
        context = `You are a helpful reading companion. Below is the text content extracted from the document: "${selectedDoc.name}". Use this context to answer the user's questions clearly, concisely, and with precision.\n\n[DOCUMENT CONTENT START]\n${selectedDoc.text.slice(0, 50000)}\n[DOCUMENT CONTENT END]\n\n`; // Safe slice for standard tokens window
      } else if (documents.length > 0) {
        context = `You are a helpful reading companion. Below is context aggregated from your notebooks. Try to reference which source file you find relevant answers in.\n\n`;
        documents.forEach((doc, idx) => {
          context += `[DOCUMENT ${idx + 1}: ${doc.name}]\n${doc.text.slice(0, 15000)}\n\n`;
        });
      } else {
        context = "You are a helpful academic AI Notebook assistant. Currently, there are no documents uploaded. Answer general concepts politely and remind the user that they can upload PDFs in the sidebar for personalized analysis.";
      }

      const systemPrompt = `You are io.notebook AI, a clean-cut Google I/O styled intelligent document analytical engine. Follow clean formatting. Keep paragraphs light, use bullet points, and utilize LaTeX style for formulas where relevant (e.g. enclose inline formulas in single $ and multiline formulas in double $$). Always sound friendly, professional, and insight-oriented.`;
      
      const fullPromptWithContext = `${context}\n\nUser Question: ${textToSend}`;

      const reply = await callGeminiAPI(fullPromptWithContext, systemPrompt);
      
      setMessages(prev => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'model',
          text: reply,
          timestamp: new Date()
        }
      ]);
    } catch (err) {
      console.error(err);
      setMessages(prev => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'system',
          text: `Error generating response: ${err.message || 'Unknown Network Issue'}`,
          isError: true,
          timestamp: new Date()
        }
      ]);
    } finally {
      setIsGenerating(false);
    }
  };

  // Preset prompts
  const triggerPresetAction = (type) => {
    if (!selectedDoc) {
      alert("Please select or upload a document in the left sidebar first.");
      return;
    }

    let prompt = "";
    switch (type) {
      case 'summary':
        prompt = `Could you please provide a highly structured, comprehensive executive summary of this document, mentioning key findings and overall takeaways?`;
        break;
      case 'concepts':
        prompt = `Analyze this PDF and extract the top 5 key concepts, terminologies, or frameworks. For each, give a clear 2-sentence explanation and any notable references.`;
        break;
      case 'quiz':
        prompt = `Generate a 3-question conceptual quiz (with multiple choice options and detailed answers) to help me test my active reading comprehension of this document.`;
        break;
      default:
        return;
    }
    handleSendMessage(prompt);
  };

  // Filtered Documents list for search
  const filteredDocs = documents.filter(doc => 
    doc.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className={`h-screen w-screen flex flex-col overflow-hidden transition-colors duration-300 ${theme === 'dark' ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-800'}`}>
      
      {/* Top Banner Header */}
      <header className={`px-6 py-4 flex items-center justify-between border-b shrink-0 transition-colors ${theme === 'dark' ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'} backdrop-blur-md z-40`}>
        <div className="flex items-center gap-3">
          {/* Sidebar Toggle Button */}
          <button 
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className={`p-2 rounded-lg hover:bg-slate-500/10 transition-colors ${theme === 'dark' ? 'text-slate-400' : 'text-slate-600'}`}
            title={isSidebarOpen ? "Hide Sources" : "Show Sources"}
          >
            {isSidebarOpen ? <PanelLeftClose size={20} /> : <PanelLeftOpen size={20} />}
          </button>
          
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-blue-600 to-emerald-400 flex items-center justify-center shadow-lg shadow-blue-500/10">
              <span className="text-white font-black text-sm tracking-tight">io</span>
            </div>
            <span className="font-semibold text-lg tracking-tight">
              notebook<span className="text-blue-500 font-bold">.</span>
            </span>
          </div>
          <span className={`text-xs px-2 py-0.5 rounded-full border hidden sm:inline ${theme === 'dark' ? 'bg-slate-800/50 border-slate-700 text-slate-400' : 'bg-slate-100 border-slate-200 text-slate-500'}`}>
            powered by gemini-2.5-flash
          </span>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-3">
          {/* Custom API Key Config toggle */}
          <button
            onClick={() => setShowApiSettings(!showApiSettings)}
            className={`flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border transition-all ${
              customApiKey 
                ? 'border-emerald-500/30 text-emerald-400 bg-emerald-500/5' 
                : theme === 'dark' ? 'border-slate-800 text-slate-400 hover:bg-slate-800' : 'border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Sparkles size={13} className={customApiKey ? "animate-pulse" : ""} />
            <span>{customApiKey ? "API Token Set" : "Configure API Key"}</span>
          </button>

          {/* Theme Switcher */}
          <button 
            onClick={toggleTheme}
            className={`p-2 rounded-xl transition-all duration-300 ${theme === 'dark' ? 'bg-slate-800 text-amber-300 hover:bg-slate-700' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
            aria-label="Toggle Theme"
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>

      {/* Main Application Matrix */}
      <main className="flex-1 flex flex-col md:flex-row relative overflow-hidden min-h-0 w-full">
        
        {/* Dynamic API Configuration Modal backdrop overlay */}
        {showApiSettings && (
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className={`w-full max-w-md rounded-2xl p-6 shadow-2xl border ${theme === 'dark' ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-800'}`}>
              <div className="flex justify-between items-start mb-4">
                <h3 className="text-lg font-bold flex items-center gap-2">
                  <Sparkles className="text-blue-500" size={18} />
                  Gemini API Configuration
                </h3>
                <button 
                  onClick={() => setShowApiSettings(false)}
                  className={`text-xs px-2 py-1 rounded hover:bg-slate-500/10`}
                >
                  Close
                </button>
              </div>
              <p className="text-xs text-slate-400 mb-4 leading-relaxed">
                We'll attempt to call the built-in sandbox API environment. However, to guarantee uninterrupted query limits, you can provide your own Google AI Studio Gemini API key. It remains stored only in-memory in your local web session.
              </p>
              <div className="space-y-3">
                <label className="block text-xs font-medium text-slate-300">Google Gemini API Key</label>
                <input
                  type="password"
                  placeholder="AIzaSy..."
                  value={customApiKey}
                  onChange={(e) => setCustomApiKey(e.target.value)}
                  className={`w-full px-3 py-2 text-sm rounded-xl border focus:ring-2 focus:ring-blue-500 focus:outline-none ${
                    theme === 'dark' ? 'bg-slate-950 border-slate-800 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
                <div className="flex gap-2 justify-end pt-2">
                  {customApiKey && (
                    <button
                      onClick={() => setCustomApiKey('')}
                      className="text-xs text-rose-400 hover:underline px-3"
                    >
                      Clear Key
                    </button>
                  )}
                  <button
                    onClick={() => setShowApiSettings(false)}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold"
                  >
                    Save & Apply
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* COLUMN 1: LEFT SIDEBAR (Sources & Document Uploads) */}
        <section className={`transition-all duration-300 ease-in-out border-r shrink-0 flex flex-col min-h-0 ${
          isSidebarOpen ? 'w-full md:w-80 h-[30vh] md:h-full' : 'w-0 h-0 overflow-hidden md:border-r-0'
        } ${theme === 'dark' ? 'bg-slate-900/40 border-slate-800/80' : 'bg-slate-50/50 border-slate-200'}`}>
          
          <div className="p-4 border-b border-transparent flex flex-col gap-3 shrink-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Layers size={12} />
                Sources ({documents.length})
              </span>
              
              {/* Reset sources state */}
              {documents.length > 0 && (
                <button 
                  onClick={() => {
                    if(confirm("Are you sure you want to clear all loaded notebooks?")) {
                      setDocuments([]);
                      setSelectedDocId(null);
                    }
                  }}
                  className="text-[10px] text-rose-400 hover:underline flex items-center gap-0.5"
                >
                  <Trash2 size={10} /> Clear All
                </button>
              )}
            </div>

            {/* Drag & Drop PDF upload triggers */}
            <div 
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-3 text-center cursor-pointer transition-all hover:border-blue-500/50 hover:bg-blue-500/5 flex flex-col items-center justify-center gap-1 group ${
                theme === 'dark' ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="w-8 h-8 rounded-full bg-blue-500/10 flex items-center justify-center text-blue-500 group-hover:scale-110 transition-transform">
                <Upload size={16} />
              </div>
              <div>
                <span className="text-xs font-semibold block text-blue-500">Upload PDF Documents</span>
                <span className="text-[10px] text-slate-400">Drag & Drop or click to browse</span>
              </div>
              <input 
                ref={fileInputRef}
                type="file" 
                multiple 
                accept="application/pdf" 
                className="hidden" 
                onChange={handleFileUpload}
              />
            </div>
          </div>

          {/* Quick source search inside sidebar */}
          {documents.length > 0 && (
            <div className="px-4 pb-2 shrink-0">
              <div className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs ${
                theme === 'dark' ? 'bg-slate-950 border-slate-855' : 'bg-white border-slate-200'
              }`}>
                <Search size={12} className="text-slate-400 shrink-0" />
                <input 
                  type="text" 
                  placeholder="Search sources..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="bg-transparent focus:outline-none w-full text-xs"
                />
              </div>
            </div>
          )}

          {/* List of files parsed */}
          <div className="flex-1 overflow-y-auto px-2 pb-4 space-y-1 scrollbar-thin min-h-0">
            {isLoadingPdf && (
              <div className="p-4 flex items-center justify-center gap-2 text-xs text-blue-400">
                <Loader2 className="animate-spin" size={14} />
                <span>Reading pages & preparing tokens...</span>
              </div>
            )}

            {filteredDocs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                {!searchQuery ? "No research papers or documents active." : "No matches found."}
              </div>
            ) : (
              filteredDocs.map((doc) => {
                const isSelected = doc.id === selectedDocId;
                return (
                  <div
                    key={doc.id}
                    onClick={() => setSelectedDocId(doc.id)}
                    className={`group w-full p-3 rounded-xl cursor-pointer transition-all flex items-start gap-3 border ${
                      isSelected 
                        ? 'border-blue-500/20 bg-blue-500/10 text-blue-400 shadow-sm' 
                        : theme === 'dark' 
                          ? 'border-transparent text-slate-300 hover:bg-slate-800/40' 
                          : 'border-transparent text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className={`p-2 rounded-lg shrink-0 ${isSelected ? 'bg-blue-500/20 text-blue-400' : theme === 'dark' ? 'bg-slate-800' : 'bg-slate-200'}`}>
                      <FileText size={16} />
                    </div>
                    
                    <div className="flex-1 min-w-0 text-left">
                      <p className="text-xs font-semibold truncate leading-tight mb-1">{doc.name}</p>
                      <div className="flex items-center gap-2 text-[10px] text-slate-400">
                        <span>{doc.pages} pages</span>
                        <span>•</span>
                        <span>{doc.size}</span>
                      </div>
                    </div>

                    <button
                      onClick={(e) => deleteDocument(doc.id, e)}
                      className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-rose-500/10 text-slate-400 hover:text-rose-400 transition-all shrink-0"
                      title="Remove document"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* COLUMN 2: CENTER WORKSPACE (Document Viewer & Extracted Knowledge) */}
        <section className="flex-1 flex flex-col h-[45vh] md:h-full overflow-hidden min-h-0 border-r border-transparent md:border-slate-800/40">
          
          {/* Header controls for Document View modes */}
          <div className={`px-4 py-2 border-b flex items-center justify-between shrink-0 ${
            theme === 'dark' ? 'border-slate-800 bg-slate-950/80' : 'border-slate-200 bg-white/80'
          }`}>
            <div className="flex items-center gap-1">
              <button 
                onClick={() => setActiveTab('preview')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${
                  activeTab === 'preview' 
                    ? theme === 'dark' ? 'bg-slate-800 text-white' : 'bg-slate-200 text-slate-900'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye size={13} />
                Original Preview
              </button>
              
              <button 
                onClick={() => setActiveTab('text')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${
                  activeTab === 'text' 
                    ? theme === 'dark' ? 'bg-slate-800 text-white' : 'bg-slate-200 text-slate-900'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <BookOpen size={13} />
                Extracted Text
              </button>

              <button 
                onClick={() => setActiveTab('guide')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${
                  activeTab === 'guide' 
                    ? theme === 'dark' ? 'bg-slate-800 text-white' : 'bg-slate-200 text-slate-900'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Compass size={13} />
                Insights Guide
              </button>
            </div>

            {selectedDoc && (
              <span className="text-[10px] text-slate-400 truncate max-w-[150px] sm:max-w-xs font-mono hidden md:inline">
                Active Source: {selectedDoc.name}
              </span>
            )}
          </div>

          {/* Workspace Body - Constrained and Scrollable */}
          <div className="flex-1 overflow-y-auto p-4 md:p-6 min-h-0 bg-slate-500/[0.02]">
            {!selectedDoc ? (
              // Empty State Illustration
              <div className="h-full flex flex-col items-center justify-center text-center p-6 max-w-md mx-auto">
                <div className="relative mb-6">
                  {/* Google I/O minimal geometric graphics */}
                  <div className="w-24 h-24 rounded-full bg-blue-500/10 animate-pulse absolute -inset-2"></div>
                  <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-blue-500/20 to-purple-500/20 flex items-center justify-center border border-blue-500/30 relative">
                    <BookOpen size={36} className="text-blue-500" />
                  </div>
                </div>
                <h2 className="text-lg font-bold mb-2">No Active Research</h2>
                <p className="text-xs text-slate-400 leading-relaxed mb-6">
                  Load academic PDFs or research materials into the sidebar. io.notebook will instantly index structural semantics so you can generate smart guides and chat contextually.
                </p>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs rounded-xl flex items-center gap-2 shadow-lg shadow-blue-500/20 transition-all active:scale-95"
                >
                  <Plus size={14} /> Upload First Document
                </button>
              </div>
            ) : (
              // Document Presentation modes
              <div className="h-full">
                {activeTab === 'preview' && (
                  <div className="h-full min-h-[300px] rounded-2xl overflow-hidden border border-slate-200/10 bg-slate-950 flex flex-col">
                    {/* Render original PDF iframe seamlessly */}
                    <object 
                      data={selectedDoc.url} 
                      type="application/pdf" 
                      className="w-full h-full flex-1"
                    >
                      <div className="flex flex-col items-center justify-center p-8 text-center h-full gap-4 text-slate-400">
                        <FileText size={48} className="text-slate-600 animate-bounce" />
                        <div>
                          <p className="text-xs font-bold text-slate-300">PDF In-Browser Preview Unavailable</p>
                          <p className="text-[10px] text-slate-500 mt-1 max-w-xs">Your browser doesn't support built-in PDF objects. Please switch to the "Extracted Text" tab to read & index.</p>
                        </div>
                        <a 
                          href={selectedDoc.url} 
                          download={selectedDoc.name}
                          className="px-4 py-1.5 bg-blue-600 text-white text-xs font-semibold rounded-lg"
                        >
                          Download Document
                        </a>
                      </div>
                    </object>
                  </div>
                )}

                {activeTab === 'text' && (
                  <div className={`rounded-2xl p-6 border ${
                    theme === 'dark' ? 'bg-slate-900/40 border-slate-800' : 'bg-white border-slate-200'
                  } font-serif leading-relaxed text-sm max-w-3xl mx-auto space-y-4 shadow-sm`}>
                    <div className="border-b pb-4 mb-4 not-italic font-sans">
                      <h1 className="text-xl font-bold">{selectedDoc.name}</h1>
                      <p className="text-xs text-slate-400 mt-1">Uploaded at {selectedDoc.uploadTime} • Extracted: {selectedDoc.text.length} characters</p>
                    </div>
                    {/* Preserves spaces and layouts elegantly */}
                    <div className="whitespace-pre-wrap select-text selection:bg-blue-500/20">
                      {selectedDoc.text}
                    </div>
                  </div>
                )}

                {activeTab === 'guide' && (
                  <div className="max-w-2xl mx-auto space-y-6">
                    <div className={`p-6 rounded-2xl border ${
                      theme === 'dark' ? 'bg-gradient-to-br from-blue-950/20 to-slate-900 border-slate-800' : 'bg-gradient-to-br from-blue-50/50 to-white border-slate-200'
                    }`}>
                      <h3 className="text-sm font-bold flex items-center gap-1.5 mb-2">
                        <Sparkles className="text-amber-400" size={15} />
                        Active Source Workspace AI Actions
                      </h3>
                      <p className="text-xs text-slate-400 leading-relaxed mb-4">
                        Quickly invoke specialized model queries targeting "<span className="font-semibold text-slate-200">{selectedDoc.name}</span>". Results will stream straight into your interactive Chat module on the right.
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <button
                          onClick={() => triggerPresetAction('summary')}
                          className={`p-3 rounded-xl border text-left hover:scale-[1.02] transition-transform flex flex-col justify-between h-28 ${
                            theme === 'dark' ? 'bg-slate-900/80 border-slate-800 hover:border-blue-500/40' : 'bg-white border-slate-200 hover:border-blue-500/40'
                          }`}
                        >
                          <BookOpen className="text-blue-400" size={18} />
                          <div>
                            <span className="text-xs font-bold block mb-1">Executive Summary</span>
                            <span className="text-[10px] text-slate-400 line-clamp-2">Condense key theories, methodologies & outcomes.</span>
                          </div>
                        </button>

                        <button
                          onClick={() => triggerPresetAction('concepts')}
                          className={`p-3 rounded-xl border text-left hover:scale-[1.02] transition-transform flex flex-col justify-between h-28 ${
                            theme === 'dark' ? 'bg-slate-900/80 border-slate-800 hover:border-emerald-500/40' : 'bg-white border-slate-200 hover:border-emerald-500/40'
                          }`}
                        >
                          <Compass className="text-emerald-400" size={18} />
                          <div>
                            <span className="text-xs font-bold block mb-1">Key Terminologies</span>
                            <span className="text-[10px] text-slate-400 line-clamp-2">Map top concepts and definitions.</span>
                          </div>
                        </button>

                        <button
                          onClick={() => triggerPresetAction('quiz')}
                          className={`p-3 rounded-xl border text-left hover:scale-[1.02] transition-transform flex flex-col justify-between h-28 ${
                            theme === 'dark' ? 'bg-slate-900/80 border-slate-800 hover:border-purple-500/40' : 'bg-white border-slate-200 hover:border-purple-500/40'
                          }`}
                        >
                          <FileQuestion className="text-purple-400" size={18} />
                          <div>
                            <span className="text-xs font-bold block mb-1">Practice Quiz</span>
                            <span className="text-[10px] text-slate-400 line-clamp-2">Generate flashcard-style assessment checks.</span>
                          </div>
                        </button>
                      </div>
                    </div>

                    {/* Metadata & File Breakdown cards */}
                    <div className={`p-5 rounded-2xl border ${theme === 'dark' ? 'bg-slate-900/40 border-slate-800' : 'bg-white border-slate-200'}`}>
                      <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">Document Statistics</h4>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
                        <div className="p-3 rounded-xl bg-slate-500/5">
                          <span className="text-lg font-mono font-bold block text-blue-400">{selectedDoc.pages}</span>
                          <span className="text-[10px] text-slate-400 uppercase">Pages</span>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-500/5">
                          <span className="text-base font-mono font-bold block text-emerald-400 truncate">{selectedDoc.text.split(/\s+/).length}</span>
                          <span className="text-[10px] text-slate-400 uppercase">Words</span>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-500/5">
                          <span className="text-base font-mono font-bold block text-purple-400 truncate">{selectedDoc.size}</span>
                          <span className="text-[10px] text-slate-400 uppercase">Size</span>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-500/5">
                          <span className="text-base font-mono font-bold block text-amber-400 truncate">{selectedDoc.text.length}</span>
                          <span className="text-[10px] text-slate-400 uppercase">Chars</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* COLUMN 3: RIGHT PANEL (AI Assistant Chatbot) */}
        <section className={`w-full md:w-96 flex flex-col border-t md:border-t-0 md:border-l h-[40vh] md:h-full min-h-0 ${
          theme === 'dark' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}>
          
          {/* Active AI Context indicators */}
          <div className="p-4 border-b border-transparent flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <div className="relative">
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-500 rounded-full animate-ping"></span>
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-500 rounded-full"></span>
                <MessageSquare className="text-blue-500" size={18} />
              </div>
              <div>
                <span className="text-xs font-bold block">Notebook Assistant</span>
                <span className="text-[10px] text-slate-400 leading-none">
                  {selectedDoc ? `Consulting "${selectedDoc.name.slice(0, 15)}..."` : "Active global context"}
                </span>
              </div>
            </div>

            {/* Clear conversations */}
            {messages.length > 1 && (
              <button 
                onClick={() => setMessages([
                  {
                    id: 'welcome',
                    role: 'model',
                    text: "Hi! How can I help you digest your research material today?",
                    timestamp: new Date()
                  }
                ])}
                className="text-[10px] text-slate-400 hover:text-rose-400 hover:underline"
              >
                Reset Chat
              </button>
            )}
          </div>

          {/* Chat History Viewport - Strict Auto Scroll container */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin min-h-0">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isSystem = msg.role === 'system';

              if (isSystem) {
                return (
                  <div key={msg.id} className="flex justify-center">
                    <div className={`px-3 py-1.5 rounded-lg text-[10px] flex items-center gap-1.5 max-w-[90%] ${
                      msg.isError 
                        ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' 
                        : theme === 'dark' ? 'bg-slate-800/60 text-slate-400' : 'bg-slate-100 text-slate-500'
                    }`}>
                      <Sparkles size={11} className="shrink-0" />
                      <span className="leading-normal">{msg.text}</span>
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] rounded-2xl p-3 text-xs leading-relaxed ${
                    isUser 
                      ? 'bg-blue-600 text-white rounded-tr-none shadow-md shadow-blue-500/10' 
                      : theme === 'dark' 
                        ? 'bg-slate-800 text-slate-200 rounded-tl-none border border-slate-700/50' 
                        : 'bg-slate-100 text-slate-800 rounded-tl-none border border-slate-200'
                  }`}>
                    {/* Message Header */}
                    <div className="flex items-center justify-between gap-4 mb-1.5 opacity-60 text-[9px] font-semibold">
                      <span>{isUser ? 'You' : 'io.notebook AI'}</span>
                      <span>
                        {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    {/* Message text with basic paragraph formatting */}
                    <div className="whitespace-pre-line select-text">
                      {msg.text}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Simulated Model generation/stream loader */}
            {isGenerating && (
              <div className="flex justify-start">
                <div className={`max-w-[85%] rounded-2xl rounded-tl-none p-3 text-xs border ${
                  theme === 'dark' ? 'bg-slate-800 border-slate-700/50' : 'bg-slate-100 border-slate-200'
                }`}>
                  <div className="flex items-center gap-2 text-slate-400 text-xs">
                    <Loader2 className="animate-spin text-blue-500" size={14} />
                    <span>Gemini is reading PDF context...</span>
                  </div>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Quick Action prompts footer context chips */}
          {documents.length > 0 && (
            <div className={`p-2 border-t flex gap-1.5 overflow-x-auto scrollbar-none whitespace-nowrap shrink-0 ${
              theme === 'dark' ? 'border-slate-800/60' : 'border-slate-200'
            }`}>
              <button 
                onClick={() => handleSendMessage("Synthesize the main conclusions from this PDF.")}
                className={`text-[10px] px-2.5 py-1 rounded-full border transition-all ${
                  theme === 'dark' ? 'bg-slate-800/40 border-slate-700 text-slate-300 hover:bg-slate-800' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                Summarize conclusions
              </button>
              <button 
                onClick={() => handleSendMessage("Who are the primary authors/contributors mentioned here, and what is their background/theory?")}
                className={`text-[10px] px-2.5 py-1 rounded-full border transition-all ${
                  theme === 'dark' ? 'bg-slate-800/40 border-slate-700 text-slate-300 hover:bg-slate-800' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                Who are the authors?
              </button>
              <button 
                onClick={() => handleSendMessage("Highlight the methodological limitations of the experiments or ideas presented in the document.")}
                className={`text-[10px] px-2.5 py-1 rounded-full border transition-all ${
                  theme === 'dark' ? 'bg-slate-800/40 border-slate-700 text-slate-300 hover:bg-slate-800' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                Identify limitations
              </button>
            </div>
          )}

          {/* Chat Form inputs box */}
          <div className={`p-4 border-t shrink-0 ${theme === 'dark' ? 'border-slate-800 bg-slate-900/60' : 'border-slate-200 bg-slate-50'}`}>
            <form 
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                placeholder={selectedDoc ? "Ask a question about this document..." : "Upload files first or chat here..."}
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                className={`flex-1 px-3 py-2 text-xs rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 border ${
                  theme === 'dark' ? 'bg-slate-950 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
                }`}
              />
              <button
                type="submit"
                disabled={!inputMessage.trim() || isGenerating}
                className="p-2.5 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-500/20 disabled:text-slate-500 text-white rounded-xl transition-all flex items-center justify-center shrink-0 active:scale-95"
                title="Send query"
              >
                <Send size={14} />
              </button>
            </form>
          </div>
        </section>

      </main>
    </div>
  );
}