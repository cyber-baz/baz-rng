export function renderAuraList(inventory: Array<{name: string; hex: string}>, equippedAura: {name: string; hex: string}): string {
    if (inventory.length === 0) {
        return '<p style="text-align:center; color:#aab4c4; padding:12px;">No auras yet. Roll with R to find some!</p>';
    }
    return inventory.map((item, index) => {
        const isEquipped = equippedAura === item;
        return `<div class="inv-item"><span style="color:${item.hex}; font-weight:bold;">${item.name}${isEquipped ? ' <small style="color:#7ee2a8;">• worn</small>' : ''}</span><div><button class="btn-action btn-equip" onclick="equipItem(${index})" ${isEquipped ? 'disabled' : ''}>${isEquipped ? 'Equipped' : 'Equip'}</button><button class="btn-action btn-delete" title="Delete ${item.name}" aria-label="Delete ${item.name}" onclick="deleteItem(${index})">Delete</button></div></div>`;
    }).join('');
}
