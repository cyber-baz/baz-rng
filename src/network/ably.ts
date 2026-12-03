export let ablyRoom: any = null;
export let playersChannel: any = null;
const ABLY_ROOM_NAME = 'bazs-rng-global';
const GLOBAL_LUCK_CHANNEL_NAME = 'bazs-rng-global-luck';
const ABLY_TOKEN_ENDPOINT = window.ABLY_TOKEN_ENDPOINT || '/api/ably-token';
const ablyStatus = document.getElementById('ably-status');

type AblyDependencies = {
    addChatMsg: (text: string, cssClass?: string, fadeAfter?: number) => void;
    escapeHtml: (value: string) => string;
    setAblyStatus: (text: string, color?: string) => void;
    playerGroup: { position: { x: number; y: number; z: number }; rotation: { y: number } };
    updateRemotePlayer: (member: any) => void;
    removeRemotePlayer: (clientId: string) => void;
    publishPlayerPosition: (force?: boolean) => void;
    onGlobalLuckState: (state: any) => void;
};
let deps: AblyDependencies;
function addChatMsg(...args: Parameters<AblyDependencies['addChatMsg']>) { deps.addChatMsg(...args); }
function escapeHtml(value: string) { return deps.escapeHtml(value); }
function setAblyStatus(text: string, color?: string) { deps.setAblyStatus(text, color); }
function updateRemotePlayer(member: any) { deps.updateRemotePlayer(member); }
function removeRemotePlayer(clientId: string) { deps.removeRemotePlayer(clientId); }
function publishPlayerPosition(force?: boolean) { deps.publishPlayerPosition(force); }
export function getAnonymousClientId() {

    const key = 'bazs_rng_client_id';
    let id = localStorage.getItem(key);
    if (!id) {
        id = `player-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        localStorage.setItem(key, id);
    }
    return id;
}

async function initAblyChat() {
    if (!window.AblyPubSub || !window.AblyChat) {
        setAblyStatus('CHAT: SDK unavailable', '#f39c12');
        return;
    }
    const clientId = getAnonymousClientId();
    const pubsubDeviceClient = window.AblyPubSub.createClient({
        authCallback: async (tokenParams, callback) => {
            try {
                const endpoint = `${ABLY_TOKEN_ENDPOINT}?clientId=${encodeURIComponent(clientId)}`;
                const response = await fetch(endpoint, { headers: { Accept: 'application/json' } });
                if (!response.ok) throw new Error(`Token endpoint returned ${response.status}`);
                callback(null, await response.json());
            } catch (error) {
                callback(error, null);
            }
        },
    });
    pubsubDeviceClient.connection.on((stateChange) => {
        if (stateChange.current === 'connected') setAblyStatus('CHAT: online', '#70d6a2');
        else if (stateChange.current === 'failed' || stateChange.current === 'suspended') setAblyStatus(`CHAT: ${stateChange.current}`, '#e88989');
        else setAblyStatus(`CHAT: ${stateChange.current}…`);
    });

    const chatClient = window.AblyChat.createChatClient(pubsubDeviceClient);
    ablyRoom = await chatClient.rooms.get(ABLY_ROOM_NAME);
    ablyRoom.messages.subscribe((event) => {
        const message = event.message || {};
        const sender = message.clientId || event.clientId || 'player';
        addChatMsg(`<b style="color:#7ec8e3;">${escapeHtml(sender)}:</b> ${escapeHtml(String(message.text || ''))}`, 'player', 12000);
    });
    ablyRoom.presence.subscribe((event) => {
        const member = event.member || {};
        const name = escapeHtml(member.clientId || 'player');
        if (event.type === 'enter') addChatMsg(`🟢 <b>${name}</b> entered the island chat.`, 'system', 5000);
        if (event.type === 'leave') addChatMsg(`⚪ <b>${name}</b> left the island chat.`, 'system', 5000);
    });
    await ablyRoom.attach();
    await ablyRoom.presence.enter({ status: 'exploring' });

    playersChannel = pubsubDeviceClient.channels.get('bazs-rng-players');
    playersChannel.presence.subscribe((presenceMessage) => {
        const member = presenceMessage;
        if (member.action === 'leave' || member.action === 'absent') removeRemotePlayer(member.clientId);
        else updateRemotePlayer(member);
    });
    await playersChannel.attach();
    const existingPlayers = await playersChannel.presence.get();
    existingPlayers.forEach(updateRemotePlayer);
    await playersChannel.presence.enter({
        x: deps.playerGroup.position.x, y: deps.playerGroup.position.y, z: deps.playerGroup.position.z,
        yaw: deps.playerGroup.rotation.y, moving: false
    });
    publishPlayerPosition(true);

    try {
        const globalLuckChannel = pubsubDeviceClient.channels.get(GLOBAL_LUCK_CHANNEL_NAME);
        globalLuckChannel.subscribe('state', (message) => deps.onGlobalLuckState(message?.data));
        await globalLuckChannel.attach();
        const history = await globalLuckChannel.history({ limit: 1 });
        const latestState = history?.items?.[0]?.data;
        if (latestState) deps.onGlobalLuckState(latestState);
    } catch (error) {
        // This optional feature must not interrupt existing chat or player-presence initialization.
        console.warn('Global luck channel unavailable; existing online features remain active.', error);
    }
}

export function initAblyRealtime(dependencies: AblyDependencies): Promise<void> {
    deps = dependencies;
    return initAblyChat();
}
