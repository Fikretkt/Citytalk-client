import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { 
  MapPin, Send, MessageSquare, Users, Radio, Zap, 
  LogOut, Lock, Unlock, Navigation, Map as MapIcon,
  Crosshair, Shield, Activity, Plus, X
} from 'lucide-react';
import { io, Socket } from 'socket.io-client';

// --- CONFIGURATION ---
// Set this to TRUE when you deploy your Node.js server.
// Set this to FALSE to keep using the in-browser simulation.
const USE_REAL_SERVER = true; 
const REAL_SERVER_URL = "https://citytalkbackend.onrender.com"; // Change this to your Render/Heroku URL

// --- TYPES ---
type User = {
  id: string;
  nickname: string;
  status: string;
  city: string;
  isOnline: boolean;
  avatarUrl: string;
  coords: { lat: number; lng: number };
};

type Message = {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  roomId?: string; // If null, public city chat
  isPrivate?: boolean;
  targetUserId?: string;
};

type Room = {
  id: string;
  name: string;
  city: string;
  isLocked: boolean;
  password?: string;
  creatorId: string;
};

type VibeType = 'party' | 'bar' | 'food' | 'event';

type Vibe = {
  id: string;
  type: VibeType;
  note: string;
  creatorId: string;
  creatorName: string;
  city: string;
  coords: { lat: number; lng: number };
  expiresAt: number;
};

type ServerData = {
  users: Record<string, User>;
  messages: Message[];
  rooms: Room[];
  vibes: Vibe[];
};

// --- SERVER INTERFACE ---
// Both MockServer and RealServer must implement this to be swap-able
interface CityServer {
  subscribe(callback: (data: ServerData) => void): () => void;
  notify(): void;
  login(nickname: string, status: string, coords: { lat: number; lng: number }): Promise<User>;
  sendMessage(senderId: string, text: string, roomId?: string, targetUserId?: string): void;
  createRoom(creatorId: string, name: string, password?: string): void;
  addVibe(creatorId: string, type: VibeType, note: string): void;
  getMessagesForContext(user: User, messages: Message[], activeRoomId: string | null, activeDmUserId: string | null): Message[];
}

// --- 1. MOCK BACKEND (Simulating Node.js/Socket.io) ---
class MockServer implements CityServer {
  users: Record<string, User> = {};
  messages: Message[] = [];
  rooms: Room[] = [];
  vibes: Vibe[] = [];
  listeners: ((data: ServerData) => void)[] = [];

  constructor() {
    this.seedData();
    setInterval(() => this.cleanupVibes(), 60000); 
  }

  seedData() {
    const cities = ['Istanbul', 'Ankara', 'Izmir', 'CyberCity'];
    const statuses = ['Coding', 'Drinking Coffee', 'Exploring', 'AFK'];
    
    for (let i = 0; i < 15; i++) {
      const id = `user_${i}`;
      const city = cities[Math.floor(Math.random() * cities.length)];
      this.users[id] = {
        id,
        nickname: `Runner_${i}`,
        status: statuses[Math.floor(Math.random() * statuses.length)],
        city,
        isOnline: true,
        avatarUrl: `https://ui-avatars.com/api/?name=Runner+${i}&background=0D8ABC&color=fff`,
        coords: { lat: 41.0082 + (Math.random() - 0.5) * 0.1, lng: 28.9784 + (Math.random() - 0.5) * 0.1 }
      };
    }
    
    this.vibes.push({
      id: 'vibe_1',
      type: 'party',
      note: 'Cyber Rave Start!',
      creatorId: 'user_1',
      creatorName: 'Runner_1',
      city: 'Istanbul',
      coords: { lat: 41.0122, lng: 28.9760 },
      expiresAt: Date.now() + 3600000
    });
  }

  subscribe(callback: (data: ServerData) => void) {
    this.listeners.push(callback);
    return () => {
      this.listeners = this.listeners.filter(l => l !== callback);
    };
  }

  notify() {
    this.listeners.forEach(l => l({ 
      users: this.users, 
      messages: this.messages, 
      rooms: this.rooms, 
      vibes: this.vibes 
    }));
  }

  async login(nickname: string, status: string, coords: { lat: number, lng: number }): Promise<User> {
    // Simulate network delay
    await new Promise(resolve => setTimeout(resolve, 600));

    const id = `user_${Date.now()}`;
    const city = this.detectCity(coords);
    const user: User = {
      id,
      nickname,
      status: status || 'Online',
      city,
      isOnline: true,
      avatarUrl: `https://ui-avatars.com/api/?name=${nickname}&background=111&color=00F0FF&font-size=0.4`,
      coords
    };
    this.users[id] = user;
    this.notify();
    return user;
  }

  detectCity(coords: {lat: number, lng: number}) {
    if (coords.lat > 40 && coords.lat < 42 && coords.lng > 28 && coords.lng < 30) return 'Istanbul';
    return 'Istanbul'; 
  }

  sendMessage(senderId: string, text: string, roomId?: string, targetUserId?: string) {
    const sender = this.users[senderId];
    if (!sender) return;

    const msg: Message = {
      id: `msg_${Date.now()}`,
      senderId,
      senderName: sender.nickname,
      text,
      timestamp: Date.now(),
      roomId,
      targetUserId,
      isPrivate: !!targetUserId
    };
    this.messages.push(msg);
    this.notify();
  }

  createRoom(creatorId: string, name: string, password?: string) {
    const creator = this.users[creatorId];
    if (!creator) return;
    
    const room: Room = {
      id: `room_${Date.now()}`,
      name,
      city: creator.city,
      isLocked: !!password,
      password,
      creatorId
    };
    this.rooms.push(room);
    this.notify();
  }

  addVibe(creatorId: string, type: VibeType, note: string) {
    const creator = this.users[creatorId];
    if (!creator) return;

    const vibe: Vibe = {
      id: `vibe_${Date.now()}`,
      type,
      note,
      creatorId,
      creatorName: creator.nickname,
      city: creator.city,
      coords: creator.coords, 
      expiresAt: Date.now() + (3 * 60 * 60 * 1000) 
    };
    this.vibes.push(vibe);
    this.notify();
  }

  cleanupVibes() {
    const now = Date.now();
    this.vibes = this.vibes.filter(v => v.expiresAt > now);
    this.notify();
  }

  getMessagesForContext(user: User, messages: Message[], activeRoomId: string | null, activeDmUserId: string | null) {
    if (activeDmUserId) {
      return messages.filter(m => 
        (m.senderId === user.id && m.targetUserId === activeDmUserId) ||
        (m.senderId === activeDmUserId && m.targetUserId === user.id)
      );
    }
    if (activeRoomId) {
      return messages.filter(m => m.roomId === activeRoomId);
    }
    // Public city chat
    return messages.filter(m => !m.roomId && !m.targetUserId && this.users[m.senderId]?.city === user.city);
  }
}

// --- 2. REAL SERVER ADAPTER (Socket.io) ---
class RealServer implements CityServer {
  socket: Socket;
  data: ServerData = { users: {}, messages: [], rooms: [], vibes: [] };
  listeners: ((data: ServerData) => void)[] = [];

  constructor() {
    this.socket = io(REAL_SERVER_URL, {
        transports: ['websocket', 'polling']
    });

    this.socket.on('connect', () => {
        console.log('Connected to grid:', this.socket.id);
    });

    this.socket.on('sync_data', (newData: ServerData) => {
        this.data = newData;
        this.notify();
    });
  }

  subscribe(callback: (data: ServerData) => void) {
    this.listeners.push(callback);
    return () => {
        this.listeners = this.listeners.filter(l => l !== callback);
    };
  }

  notify() {
    this.listeners.forEach(l => l(this.data));
  }

  async login(nickname: string, status: string, coords: { lat: number; lng: number }): Promise<User> {
    return new Promise((resolve) => {
        this.socket.emit('login', { nickname, status, coords }, (user: User) => {
            resolve(user);
        });
    });
  }

  sendMessage(senderId: string, text: string, roomId?: string, targetUserId?: string): void {
    this.socket.emit('sendMessage', { senderId, text, roomId, targetUserId });
  }

  createRoom(creatorId: string, name: string, password?: string): void {
    this.socket.emit('createRoom', { creatorId, name, password });
  }

  addVibe(creatorId: string, type: VibeType, note: string): void {
    this.socket.emit('addVibe', { creatorId, type, note });
  }

  getMessagesForContext(user: User, messages: Message[], activeRoomId: string | null, activeDmUserId: string | null) {
    // Logic is same as Mock, but using the passed messages array
    if (activeDmUserId) {
      return messages.filter(m => 
        (m.senderId === user.id && m.targetUserId === activeDmUserId) ||
        (m.senderId === activeDmUserId && m.targetUserId === user.id)
      );
    }
    if (activeRoomId) {
      return messages.filter(m => m.roomId === activeRoomId);
    }
    return messages.filter(m => !m.roomId && !m.targetUserId); 
  }
}

// --- INSTANTIATE SERVER ---
const server = USE_REAL_SERVER ? new RealServer() : new MockServer();

// --- COMPONENTS ---

// 1. LOGIN SCREEN
const LoginScreen = ({ onLogin }: { onLogin: (user: User) => void }) => {
  const [nickname, setNickname] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = () => {
    if (!nickname) return;
    setLoading(true);
    
    // Simulate getting location
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const coords = { lat: position.coords.latitude, lng: position.coords.longitude };
          const user = await server.login(nickname, status, coords);
          onLogin(user);
        },
        async (err) => {
          // Fallback coords (Istanbul)
          const coords = { lat: 41.0082, lng: 28.9784 };
          const user = await server.login(nickname, status, coords);
          onLogin(user);
        }
      );
    } else {
        const coords = { lat: 41.0082, lng: 28.9784 };
        server.login(nickname, status, coords).then(user => onLogin(user));
    }
  };

  return (
    <div className="flex flex-col items-center justify-center h-screen bg-[#050505] relative p-6">
      <div className="scanline"></div>
      
      {/* Logo */}
      <div className="mb-12 text-center">
        <h1 className="text-6xl font-black tracking-tighter text-white font-cyber">
          CITY<span className="font-light text-[#00F0FF] neon-text-cyan">TALK</span>
        </h1>
        <p className="mt-2 text-[#D946EF] font-mono-tech tracking-widest text-sm uppercase">
          Anonymous Geo-Social Grid
        </p>
      </div>

      {/* Form */}
      <div className="w-full max-w-sm space-y-6 z-10">
        <div className="space-y-1">
          <label className="text-xs text-gray-500 font-mono-tech uppercase">Codename</label>
          <input
            type="text"
            className="w-full bg-[#111] border border-[#333] text-[#00F0FF] p-4 rounded-sm focus:border-[#00F0FF] focus:outline-none font-mono-tech tracking-wide placeholder-gray-700 transition-colors"
            placeholder="ENTER_ALIAS"
            value={nickname}
            onChange={e => setNickname(e.target.value)}
          />
        </div>
        
        <div className="space-y-1">
          <label className="text-xs text-gray-500 font-mono-tech uppercase">Status (Optional)</label>
          <input
            type="text"
            className="w-full bg-[#111] border border-[#333] text-gray-300 p-4 rounded-sm focus:border-[#D946EF] focus:outline-none font-mono-tech placeholder-gray-700 transition-colors"
            placeholder="CURRENT_MOOD"
            value={status}
            onChange={e => setStatus(e.target.value)}
          />
        </div>

        <button
          onClick={handleLogin}
          disabled={loading || !nickname}
          className={`w-full p-4 mt-4 font-bold tracking-widest text-black uppercase transition-all duration-200 transform rounded-sm font-cyber
            ${loading ? 'bg-gray-700 cursor-wait' : 'bg-[#00F0FF] hover:bg-[#D946EF] hover:text-white neon-box-cyan'}
          `}
        >
          {loading ? 'INITIATING_UPLINK...' : 'CONNECT_TO_GRID'}
        </button>
      </div>
      
      <div className="absolute bottom-6 text-xs text-gray-800 font-mono-tech">
        LOC_SERVICE: ACTIVE | ENCRYPTION: NONE
      </div>
    </div>
  );
};

// 2. MAIN APP
const App = () => {
  const [user, setUser] = useState<User | null>(null);
  const [tab, setTab] = useState<'chat' | 'people' | 'rooms' | 'vibes'>('chat');
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [activeDmUserId, setActiveDmUserId] = useState<string | null>(null);
  const [showMapModal, setShowMapModal] = useState(false);
  
  // Data subscriptions
  const [data, setData] = useState<ServerData>({ users: {}, messages: [], rooms: [], vibes: [] });

  useEffect(() => {
    const unsub = server.subscribe(setData);
    server.notify(); // Initial fetch
    return unsub;
  }, []);

  if (!user) return <LoginScreen onLogin={setUser} />;

  const currentCity = user.city;
  
  // Filtered Data
  const cityUsers = (Object.values(data.users) as User[]).filter(u => u.city === currentCity);
  const activeMessages = server.getMessagesForContext(user, data.messages, activeRoomId, activeDmUserId);
  const cityRooms = data.rooms.filter(r => r.city === currentCity);
  const cityVibes = data.vibes.filter(v => v.city === currentCity);

  const activeDmUser = activeDmUserId ? data.users[activeDmUserId] : null;
  const activeRoom = activeRoomId ? cityRooms.find(r => r.id === activeRoomId) : null;

  // Helpers
  const handleExitRoom = () => {
    setActiveRoomId(null);
    setActiveDmUserId(null);
    setTab('chat');
  };

  return (
    <div className="flex flex-col h-screen bg-[#050505] text-gray-200 overflow-hidden relative">
      <div className="scanline"></div>

      {/* HEADER */}
      <header className="h-16 border-b border-[#1A1A1A] bg-[#0A0A0A] flex items-center justify-between px-4 z-20 shrink-0">
        <div className="flex items-center gap-3">
           { (activeRoom || activeDmUser) ? (
             <button onClick={handleExitRoom} className="text-[#D946EF]">
               <LogOut size={20} />
             </button>
           ) : (
            <div className={`w-2 h-2 rounded-full animate-pulse ${USE_REAL_SERVER ? 'bg-green-500' : 'bg-[#00F0FF]'}`}></div>
           )}
           <div>
             <h2 className="font-cyber font-bold text-lg leading-none text-white tracking-wide">
               {activeDmUser ? `PVT: ${activeDmUser.nickname}` : 
                activeRoom ? `RM: ${activeRoom.name}` : 
                currentCity.toUpperCase()}
             </h2>
             <span className="text-[10px] text-gray-500 font-mono-tech tracking-wider block mt-1">
               {activeDmUser ? 'ENCRYPTED CHANNEL' : 
                activeRoom ? 'CUSTOM PROTOCOL' : 
                `POP: ${cityUsers.length} | NET: ${USE_REAL_SERVER ? 'LIVE' : 'SIMULATION'}`}
             </span>
           </div>
        </div>
        <button 
          onClick={() => setShowMapModal(true)}
          className="p-2 bg-[#111] rounded-full border border-[#333] hover:border-[#00F0FF] text-[#00F0FF] transition-colors"
        >
          <MapIcon size={20} />
        </button>
      </header>

      {/* MAIN CONTENT AREA */}
      <main className="flex-1 relative overflow-hidden flex flex-col">
        {tab === 'chat' && (
          <ChatView 
            user={user} 
            messages={activeMessages} 
            onSendMessage={(txt) => server.sendMessage(user.id, txt, activeRoomId || undefined, activeDmUserId || undefined)}
            isDm={!!activeDmUserId}
          />
        )}
        {tab === 'people' && (
          <PeopleView 
            users={cityUsers} 
            currentUser={user}
            onDm={(targetId) => {
              setActiveDmUserId(targetId);
              setActiveRoomId(null);
              setTab('chat');
            }}
          />
        )}
        {tab === 'rooms' && (
          <RoomsView 
            rooms={cityRooms} 
            user={user}
            onJoin={(roomId) => {
              setActiveRoomId(roomId);
              setActiveDmUserId(null);
              setTab('chat');
            }}
            onCreate={(name, pass) => server.createRoom(user.id, name, pass)}
          />
        )}
        {tab === 'vibes' && (
          <VibesView 
            vibes={cityVibes} 
            user={user}
            onAdd={(type, note) => server.addVibe(user.id, type, note)}
            users={cityUsers}
          />
        )}
      </main>

      {/* BOTTOM NAV */}
      <nav className="h-16 bg-[#0A0A0A] border-t border-[#1A1A1A] grid grid-cols-4 z-30 shrink-0">
        <NavBtn 
          active={tab === 'chat'} 
          icon={<MessageSquare size={20} />} 
          label="SOHBET" 
          onClick={() => {
            setTab('chat');
            // Reset context if we were in people/rooms but want to go back to global/current chat
          }} 
        />
        <NavBtn 
          active={tab === 'people'} 
          icon={<Users size={20} />} 
          label="KİŞİLER" 
          onClick={() => {
             setTab('people');
             setActiveDmUserId(null); // Leave DM when checking people list
          }} 
        />
        <NavBtn active={tab === 'rooms'} icon={<Radio size={20} />} label="ODALAR" onClick={() => setTab('rooms')} />
        <NavBtn active={tab === 'vibes'} icon={<Activity size={20} />} label="NABIZ" onClick={() => setTab('vibes')} />
      </nav>

      {/* MAP MODAL */}
      {showMapModal && (
        <MapModal 
          users={cityUsers} 
          vibes={cityVibes} 
          currentUser={user}
          onClose={() => setShowMapModal(false)} 
        />
      )}
    </div>
  );
};

// --- SUB-VIEWS ---

const ChatView = ({ user, messages, onSendMessage, isDm }: { 
  user: User, 
  messages: Message[], 
  onSendMessage: (text: string) => void,
  isDm: boolean
}) => {
  const [text, setText] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  return (
    <div className="flex flex-col h-full">
      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((msg) => {
          const isMe = msg.senderId === user.id;
          return (
            <div key={msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
              <div className={`
                max-w-[75%] rounded-lg p-3 relative
                ${isMe 
                  ? 'bg-[#111] border border-[#00F0FF]/30 text-right rounded-br-none' 
                  : 'bg-[#1A1A1A] border border-gray-800 text-left rounded-bl-none'}
              `}>
                {!isMe && <div className="text-[10px] text-[#D946EF] font-bold font-mono-tech mb-1">{msg.senderName}</div>}
                <p className="text-sm font-light leading-relaxed text-gray-200">{msg.text}</p>
                <div className="text-[9px] text-gray-600 mt-2 font-mono-tech text-right">
                  {new Date(msg.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="p-3 bg-[#0A0A0A] border-t border-[#1A1A1A] flex gap-2">
        <input 
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && text && (onSendMessage(text), setText(''))}
          placeholder={isDm ? "Şifreli mesaj gönder..." : "Şehre seslen..."}
          className="flex-1 bg-[#050505] border border-[#333] rounded p-3 text-sm text-white focus:border-[#00F0FF] outline-none font-mono-tech"
        />
        <button 
          onClick={() => { if(text) { onSendMessage(text); setText(''); } }}
          className="bg-[#00F0FF] text-black p-3 rounded hover:bg-[#D946EF] transition-colors"
        >
          <Send size={18} strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );
};

const PeopleView = ({ users, currentUser, onDm }: { users: User[], currentUser: User, onDm: (id: string) => void }) => {
  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-3">
      <h3 className="text-xs font-mono-tech text-gray-500 mb-2 uppercase tracking-widest">Active Operatives ({users.length})</h3>
      {users.map(u => (
        u.id !== currentUser.id && (
          <div key={u.id} 
            onClick={() => onDm(u.id)}
            className="flex items-center gap-4 p-3 bg-[#111] border border-[#222] rounded hover:border-[#D946EF] cursor-pointer transition-all group"
          >
            <div className="relative">
              <img src={u.avatarUrl} alt={u.nickname} className="w-10 h-10 rounded-sm border border-gray-700 group-hover:border-[#D946EF]" />
              <div className="absolute -bottom-1 -right-1 w-2 h-2 bg-green-500 rounded-full border border-black shadow-[0_0_5px_rgba(0,255,0,0.8)]"></div>
            </div>
            <div className="flex-1">
              <div className="flex justify-between items-center">
                <h4 className="font-bold text-gray-200 group-hover:text-[#D946EF] transition-colors font-cyber">{u.nickname}</h4>
                <span className="text-[9px] bg-gray-900 text-gray-500 px-1 rounded font-mono-tech">
                  {getDistance(currentUser.coords, u.coords).toFixed(1)} KM
                </span>
              </div>
              <p className="text-xs text-gray-500 truncate">{u.status}</p>
            </div>
          </div>
        )
      ))}
    </div>
  );
};

const RoomsView = ({ rooms, user, onJoin, onCreate }: { rooms: Room[], user: User, onJoin: (id: string) => void, onCreate: (n: string, p: string) => void }) => {
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomPass, setNewRoomPass] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {showCreate ? (
         <div className="p-6 bg-[#0A0A0A] m-4 border border-[#333] rounded-lg animate-in fade-in slide-in-from-bottom-4">
            <h3 className="font-cyber text-[#00F0FF] mb-4 text-lg">CREATE FREQUENCY</h3>
            <div className="space-y-4">
              <input 
                className="w-full bg-black border border-gray-700 p-3 rounded text-sm text-white focus:border-[#00F0FF] outline-none" 
                placeholder="ROOM_NAME"
                value={newRoomName}
                onChange={e => setNewRoomName(e.target.value)}
              />
              <input 
                className="w-full bg-black border border-gray-700 p-3 rounded text-sm text-white focus:border-[#D946EF] outline-none" 
                placeholder="PASSWORD (OPTIONAL)"
                type="password"
                value={newRoomPass}
                onChange={e => setNewRoomPass(e.target.value)}
              />
              <div className="flex gap-2 pt-2">
                <button 
                  onClick={() => setShowCreate(false)}
                  className="flex-1 py-3 bg-[#111] text-gray-400 font-mono-tech text-xs rounded hover:bg-[#222]"
                >
                  CANCEL
                </button>
                <button 
                  onClick={() => {
                    if(newRoomName) { onCreate(newRoomName, newRoomPass); setShowCreate(false); setNewRoomName(''); setNewRoomPass(''); }
                  }}
                  className="flex-1 py-3 bg-[#00F0FF] text-black font-mono-tech font-bold text-xs rounded hover:bg-[#D946EF] hover:text-white"
                >
                  ESTABLISH
                </button>
              </div>
            </div>
         </div>
      ) : (
        <button 
          onClick={() => setShowCreate(true)}
          className="m-4 p-4 bg-[#111] border border-dashed border-gray-700 text-gray-400 font-mono-tech hover:text-[#00F0FF] hover:border-[#00F0FF] transition-all rounded"
        >
          + INITIALIZE NEW PROTOCOL
        </button>
      )}

      <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-3">
        {rooms.length === 0 && !showCreate && (
          <div className="text-center text-gray-600 font-mono-tech mt-10">NO SIGNAL DETECTED</div>
        )}
        {rooms.map(room => (
          <div key={room.id} 
            onClick={() => {
              if (room.isLocked) {
                const pass = prompt('SECURE CHANNEL. ENTER KEY:');
                if (pass === room.password) onJoin(room.id);
                else alert('ACCESS DENIED');
              } else {
                onJoin(room.id);
              }
            }}
            className="p-4 bg-[#111] border border-[#222] rounded flex justify-between items-center cursor-pointer hover:bg-[#161616] group"
          >
             <div className="flex items-center gap-3">
                {room.isLocked ? <Lock size={16} className="text-[#D946EF]" /> : <Unlock size={16} className="text-gray-600" />}
                <div>
                   <h4 className="font-bold text-gray-200 group-hover:text-[#00F0FF] font-cyber">{room.name}</h4>
                   <span className="text-[9px] text-gray-500 font-mono-tech">ID: {room.id.slice(-4)}</span>
                </div>
             </div>
             <Navigation size={16} className="text-gray-600 group-hover:text-[#00F0FF]" />
          </div>
        ))}
      </div>
    </div>
  );
};

const VibesView = ({ vibes, user, onAdd, users }: { vibes: Vibe[], user: User, onAdd: (t: VibeType, n: string) => void, users: User[] }) => {
  const [showAdd, setShowAdd] = useState(false);
  const [selectedType, setSelectedType] = useState<VibeType>('party');
  const [note, setNote] = useState('');
  
  // Sort users by distance
  const nearbyUsers = useMemo(() => {
    return [...users]
      .filter(u => u.id !== user.id)
      .map(u => ({...u, dist: getDistance(user.coords, u.coords)}))
      .sort((a,b) => a.dist - b.dist)
      .slice(0, 5);
  }, [users, user]);

  return (
    <div className="flex-1 flex flex-col relative overflow-hidden">
      {/* RADAR VISUAL */}
      <div className="h-64 bg-[#080808] relative border-b border-[#1A1A1A] flex items-center justify-center overflow-hidden">
         {/* Grid lines */}
         <div className="absolute inset-0" style={{
            backgroundImage: 'radial-gradient(circle, #1A1A1A 1px, transparent 1px)',
            backgroundSize: '20px 20px'
         }}></div>
         
         {/* Concentric circles */}
         <div className="absolute w-48 h-48 rounded-full border border-[#111] animate-pulse"></div>
         <div className="absolute w-32 h-32 rounded-full border border-[#222]"></div>
         
         {/* Scanner Line */}
         <div className="absolute w-64 h-64 bg-gradient-to-t from-transparent via-[#00F0FF]/10 to-transparent animate-[spin_4s_linear_infinite] rounded-full"></div>
         
         {/* User Dot */}
         <div className="w-3 h-3 bg-[#00F0FF] rounded-full shadow-[0_0_10px_#00F0FF] z-10 relative"></div>
         
         {/* Vibe Dots (Mock Position relative to center) */}
         {vibes.map((v, i) => (
           <div key={v.id} 
             className="absolute w-2 h-2 rounded-full animate-pulse"
             style={{
               top: `${50 + (Math.sin(i) * 30)}%`,
               left: `${50 + (Math.cos(i) * 30)}%`,
               backgroundColor: v.type === 'event' ? '#FF3D71' : '#D946EF',
               boxShadow: `0 0 5px ${v.type === 'event' ? '#FF3D71' : '#D946EF'}`
             }}
           ></div>
         ))}
         
         <div className="absolute bottom-2 right-2 text-[10px] font-mono-tech text-[#00F0FF]">
           SCANNING SECTOR: {user.city.toUpperCase()}
         </div>
      </div>

      {/* TABS FOR LISTS */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        
        {/* VIBES LIST */}
        <div className="space-y-3">
          <div className="flex justify-between items-center">
             <h3 className="text-xs font-mono-tech text-gray-400 uppercase tracking-widest flex items-center gap-2">
               <Zap size={12} /> Detected Signals
             </h3>
             <button onClick={() => setShowAdd(true)} className="text-[10px] bg-[#00F0FF] text-black px-2 py-1 rounded font-bold hover:bg-white">
               + DROP PIN
             </button>
          </div>
          {vibes.length === 0 && <div className="text-center text-gray-700 text-xs py-4">NO SIGNALS IN RANGE</div>}
          {vibes.map(v => (
            <div key={v.id} className="bg-[#111] p-3 rounded border-l-2 border-[#D946EF] flex gap-3">
              <div className="text-2xl">{getVibeIcon(v.type)}</div>
              <div>
                <div className="text-[#D946EF] font-bold text-sm uppercase font-cyber">{v.type}</div>
                <div className="text-gray-300 text-xs italic">"{v.note}"</div>
                <div className="text-[9px] text-gray-600 mt-1 font-mono-tech">BY: {v.creatorName} • T-MINUS {Math.floor((v.expiresAt - Date.now())/60000)}M</div>
              </div>
            </div>
          ))}
        </div>

        {/* NEARBY USERS LIST */}
        <div className="space-y-3">
           <h3 className="text-xs font-mono-tech text-gray-400 uppercase tracking-widest flex items-center gap-2">
             <Crosshair size={12} /> Proximity Alert
           </h3>
           {nearbyUsers.map(u => (
             <div key={u.id} className="flex justify-between items-center bg-[#0A0A0A] p-2 border-b border-[#1A1A1A]">
               <div className="flex items-center gap-2">
                 <img src={u.avatarUrl} className="w-6 h-6 rounded-full grayscale opacity-70" />
                 <span className="text-gray-400 text-xs">{u.nickname}</span>
               </div>
               <span className="text-[#00F0FF] font-mono-tech text-xs">{u.dist.toFixed(2)} KM</span>
             </div>
           ))}
        </div>
      </div>

      {/* ADD PIN MODAL */}
      {showAdd && (
        <div className="absolute inset-0 bg-black/90 z-50 flex items-center justify-center p-6">
          <div className="w-full max-w-sm bg-[#111] border border-[#333] p-4 rounded-lg shadow-[0_0_20px_rgba(0,0,0,0.8)]">
            <h3 className="text-[#00F0FF] font-cyber mb-4 text-center">BROADCAST SIGNAL</h3>
            <div className="grid grid-cols-4 gap-2 mb-4">
              {(['party', 'bar', 'food', 'event'] as VibeType[]).map(t => (
                <button 
                  key={t}
                  onClick={() => setSelectedType(t)}
                  className={`p-2 rounded flex flex-col items-center gap-1 transition-colors ${selectedType === t ? 'bg-[#D946EF] text-white' : 'bg-[#222] text-gray-500'}`}
                >
                  <span className="text-lg">{getVibeIcon(t)}</span>
                  <span className="text-[8px] uppercase">{t}</span>
                </button>
              ))}
            </div>
            <textarea 
              value={note}
              onChange={e => setNote(e.target.value)}
              className="w-full bg-black border border-gray-700 p-2 text-xs text-white rounded mb-4 focus:border-[#00F0FF] outline-none"
              placeholder="DETAILS (e.g. Free entry until 11!)"
              rows={3}
            />
            <div className="flex gap-2">
              <button onClick={() => setShowAdd(false)} className="flex-1 py-2 bg-[#222] text-gray-400 text-xs rounded">CANCEL</button>
              <button 
                onClick={() => { if(note) { onAdd(selectedType, note); setShowAdd(false); setNote(''); } }}
                className="flex-1 py-2 bg-[#00F0FF] text-black font-bold text-xs rounded"
              >
                DEPLOY
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const MapModal = ({ users, vibes, currentUser, onClose }: { users: User[], vibes: Vibe[], currentUser: User, onClose: () => void }) => {
  return (
    <div className="absolute inset-0 z-50 bg-[#050505] flex flex-col animate-in fade-in zoom-in-95 duration-200">
      <div className="p-4 border-b border-[#1A1A1A] flex justify-between items-center bg-[#0A0A0A]">
        <h2 className="font-cyber text-lg text-white">TACTICAL MAP</h2>
        <button onClick={onClose}><X className="text-[#FF3D71]" /></button>
      </div>
      
      {/* MOCK MAP CANVAS */}
      <div className="flex-1 relative bg-[#080808] overflow-hidden">
        {/* Grid Background */}
        <div className="absolute inset-0" style={{
            backgroundImage: 'linear-gradient(#111 1px, transparent 1px), linear-gradient(90deg, #111 1px, transparent 1px)',
            backgroundSize: '40px 40px'
         }}></div>
        
        {/* Center Point (You) */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center">
          <div className="w-4 h-4 bg-[#00F0FF] rounded-full shadow-[0_0_15px_#00F0FF] animate-pulse"></div>
          <span className="mt-2 text-[10px] bg-black/50 px-1 rounded text-[#00F0FF]">YOU</span>
        </div>

        {/* Scattered Random Users (Simulation) */}
        {users.slice(0, 8).map((u, i) => {
           if(u.id === currentUser.id) return null;
           // Deterministic fake positions based on index
           const top = 50 + Math.sin(i * 13) * 35;
           const left = 50 + Math.cos(i * 13) * 35;
           return (
             <div key={u.id} className="absolute flex flex-col items-center transition-all duration-1000" style={{ top: `${top}%`, left: `${left}%` }}>
               <img src={u.avatarUrl} className="w-8 h-8 rounded-full border border-gray-600" />
               <span className="text-[9px] bg-black/70 px-1 text-gray-300 mt-1">{u.nickname}</span>
             </div>
           );
        })}

        {/* Scattered Vibes */}
        {vibes.map((v, i) => {
           const top = 50 + Math.sin(i * 7) * 20;
           const left = 50 + Math.cos(i * 7) * 20;
           return (
             <div key={v.id} className="absolute flex flex-col items-center" style={{ top: `${top}%`, left: `${left}%` }}>
               <div className="text-2xl animate-bounce">{getVibeIcon(v.type)}</div>
             </div>
           );
        })}

        {/* UI Overlay */}
        <div className="absolute bottom-4 left-4 p-2 bg-black/80 border border-[#222] rounded text-[10px] font-mono-tech space-y-1">
          <div className="flex items-center gap-2"><div className="w-2 h-2 bg-[#00F0FF] rounded-full"></div> OPERATIVE</div>
          <div className="flex items-center gap-2"><div className="w-2 h-2 bg-[#D946EF] rounded-full"></div> SIGNAL</div>
        </div>
      </div>
    </div>
  );
};

// --- HELPERS ---

const NavBtn = ({ active, icon, label, onClick }: { active: boolean, icon: React.ReactNode, label: string, onClick: () => void }) => (
  <button 
    onClick={onClick}
    className={`flex flex-col items-center justify-center gap-1 transition-all
      ${active ? 'text-[#00F0FF]' : 'text-gray-600 hover:text-gray-400'}
    `}
  >
    <div className={`${active ? 'drop-shadow-[0_0_8px_rgba(0,240,255,0.6)]' : ''}`}>
      {icon}
    </div>
    <span className="text-[9px] font-bold font-mono-tech tracking-wider">{label}</span>
  </button>
);

function getDistance(c1: {lat: number, lng: number}, c2: {lat: number, lng: number}) {
  const R = 6371; // km
  const dLat = (c2.lat - c1.lat) * Math.PI / 180;
  const dLon = (c2.lng - c1.lng) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(c1.lat * Math.PI / 180) * Math.cos(c2.lat * Math.PI / 180) * 
    Math.sin(dLon/2) * Math.sin(dLon/2); 
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)); 
  return R * c;
}

function getVibeIcon(type: VibeType) {
  switch(type) {
    case 'party': return '💃';
    case 'bar': return '🍻';
    case 'food': return '🍔';
    case 'event': return '🚨';
    default: return '📍';
  }
}

const root = createRoot(document.getElementById('root')!);
root.render(<App />);
