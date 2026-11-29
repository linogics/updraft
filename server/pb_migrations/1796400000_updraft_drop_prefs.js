// Preferences stay on each device, so the server no longer stores them. Their rows and the secret flag go away.
migrate(
  (app) => {
    app.db().newQuery("DELETE FROM items WHERE coll = 'prefs'").execute();

    const items = app.findCollectionByNameOrId('items');
    items.fields.removeByName('secret');
    app.save(items);
  },
  (app) => {
    // The deleted preference rows are not restored.
    const items = app.findCollectionByNameOrId('items');
    items.fields.add(new BoolField({ name: 'secret' }));
    app.save(items);
  }
);
