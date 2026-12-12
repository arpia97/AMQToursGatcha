import {setVision} from './color-vision.js';
import { preferencesHeader, preferencesLayout, mountPreferenceTabs } from './settings-tabs.js';
import { bindNotificationSoundControl } from './notification-sound.js?v=volume';
import { notificationSettingsPanel, inboxSettings } from "./inbox-ui.js?v=settings-tabs";
import { membershipSettings } from "./donator-checkout.js?v=patreon-page";
import { cardSizeControl } from "./card-preferences.js";
import { AUTOSELL_TIERS, levelLabel } from "./card-values.js";
import { autoplayControl, setProfileAutoplay } from "./featured-song.js?v=song-length";
const $ = selector => document.querySelector(selector);
export function openGachaSettings({state, cardBy, escape, modal, section, currentCardSize, titleMode, titleMotion, avatarEditor, onTitle, save}) {
    const currentAutosell = state.me.autosell_below || "";
    const sections = [
      ["general","Profile",`<h3>Profile</h3>
        ${state.me.unverified ? '<p class="form-hint">Unverified · Awaiting host approval for player listings, auctions and trades.</p>' : ""}
        <div class="play-pref-group gacha-profile-fields">
          <label>Username<input name="username" required maxlength="32" value="${escape(state.me.name)}" autocomplete="nickname"></label>
          <p class="form-hint">Past usernames remain linked and searchable.</p>
          <label>Profile picture<select name="avatar"><option value="">Use initials</option>${state.inventory.map(i =>
            `<option value="${escape(i.card)}" ${i.card===state.me.avatar_card?"selected":""}>${escape(cardBy(i.card).name)} · ${levelLabel(i.level)}</option>`).join("")}</select></label>
          <div data-avatar-editor></div>
        </div>
        <div class="play-pref-group"><h4>Privacy</h4>
          <label class="check-label"><input type="checkbox" name="privateBalance" ${state.me.private_balance?"checked":""}> Keep my credit balance and lifetime earnings private</label>
          <label class="check-label"><input type="checkbox" name="privateCollection" ${state.me.private_collection?"checked":""}> Keep my card collection private</label>
          <p class="form-hint">Your avatar, showcase, wishlist and active listings remain public.</p>
        </div>${membershipSettings(state.patreonEnabled,!!state.me)}`],
      ["display","Display",`<h3>Display</h3><div class="play-pref-group play-pref-fields">
        <label>Colorblind mode<select id="settings-vision">
          <option value="default">Off</option>
          <option value="blue-orange">Blue / Orange</option>
          <option value="violet-gold">Violet / Gold</option>
        </select></label>
          ${titleMotion.control()}${cardSizeControl(currentCardSize())}
          <label>Anime Titles<select id="settings-title-mode" aria-label="Anime Titles"><option value="romaji" ${titleMode==="romaji"?"selected":""}>Romaji</option><option value="english" ${titleMode==="english"?"selected":""}>English</option></select></label>
        </div><div class="play-pref-group"><h4>Audio</h4>${autoplayControl()}</div>`],
      ["autosell","Pack Auto-Sell",`<h3>Pack Auto-Sell</h3><label>Auto-sell cards strictly below tier<select name="autosellBelow">
          <option value="" ${!currentAutosell?"selected":""}>Off · Keep all pulled cards</option>${AUTOSELL_TIERS.map(tier =>
            `<option value="${tier}" ${currentAutosell===tier?"selected":""}>Below ${tier}</option>`).join("")}</select></label>
          <p class="form-hint">Applies only to cards opened from card packs (including daily packs) for their Lv. 1 shop sell value. Never affects shop buys, auctions, or trades.</p>`],
      ["notifications","Notifications",notificationSettingsPanel(state.me)]
    ];
    modal(preferencesHeader("Gacha Settings")+`<form id="profile-form">${preferencesLayout("settings",sections)}
      <footer class="gacha-settings-footer"><div class="form-error" role="alert"></div><button type="submit" class="button">Save settings →</button></footer></form>`,
      "avatar-editor-modal settings-modal preferences-modal gacha-settings-modal");
    const form=$("#profile-form");
    const vision=form.querySelector('#settings-vision');
    vision.value=document.documentElement.dataset.vision || 'default';
    vision.onchange=()=>setVision(vision.value);
    mountPreferenceTabs(form,sections,section);
    bindNotificationSoundControl(form);
    avatarEditor.mount(
      $("#profile-form"),
      state.me.avatar_card,
      state.me.avatar_crop,
    );
    form.elements.avatar.onchange = event => {
      const id=event.target.value;
      avatarEditor.mount(form,id,id===state.me.avatar_card ? state.me.avatar_crop : null);
    };
    form.querySelector("[data-profile-autoplay]").onchange = event => setProfileAutoplay(event.target.checked);
    form.querySelector("#settings-title-motion").onchange = event => titleMotion.set(event.target.value);
    form.querySelector("#settings-title-mode").onchange = event => onTitle(event.target.value);
    form.onsubmit = async event => {
      event.preventDefault();
      event.stopPropagation();
      const button=form.querySelector("[type=submit]");
      if(button.disabled) return;
      const data=Object.fromEntries(new FormData(form));
      data.avatar ||= null;
      if(data.avatar) data.crop=avatarEditor.read(form);
      data.autosellBelow ||= null;
      data.privateBalance = form.elements.privateBalance.checked;
      data.privateCollection = form.elements.privateCollection.checked;
      data.notifyFriendsQuiz = form.elements.notifyFriendsQuiz.checked;
      data.noticePreferences = inboxSettings(form);
      button.disabled=true;
      try { await save(data,form); }
      catch (err) {form.querySelector(".form-error").textContent=err.message;}
      finally {button.disabled=false;}
    };
}
