// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+).
//
//   - `read_activity`: what a computer (or every computer) is doing, as a
//     sentence for a message or a voice announcement ("desk-pc in use
//     (firefox), 3 h 20 active today"), and the figures as variables for the
//     next actions of the scene. The `computer` field is a device of the
//     integration (its external id), optional.
// -----------------------------------------------------------------------------

export const SCENE_ACTIONS = {
  async read_activity(hub, { fields = {} } = {}) {
    const computer = typeof fields.computer === 'string' ? fields.computer.trim() : '';
    return hub.activity(computer || null);
  },
};
