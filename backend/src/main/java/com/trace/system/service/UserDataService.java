package com.trace.system.service;

import com.trace.system.dto.sync.UserDataBatchReq;
import com.trace.system.dto.sync.UserDataItem;
import com.trace.system.dto.sync.UserDataSaveReq;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.List;

/**
 * 前端本地数据（项目 / 档案 / 模型配置 / 助手对话等）的服务端同步服务。
 * <p>
 * 以键值形式保存在 user_data_store 表：不同访问地址（localhost:5173 与 localhost:8088）
 * 都读写同一份服务端数据，解决 localStorage 按 origin 隔离导致的数据不一致。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Service
@RequiredArgsConstructor
public class UserDataService {

    private final JdbcTemplate jdbcTemplate;

    /**
     * 查询全部数据项。
     *
     * @return 数据项列表
     */
    public List<UserDataItem> listAll() {
        return jdbcTemplate.query(
                "SELECT store_key, payload, update_time FROM user_data_store ORDER BY store_key",
                (rs, rowNum) -> new UserDataItem(
                        rs.getString("store_key"),
                        rs.getString("payload"),
                        rs.getLong("update_time")));
    }

    /**
     * 查询单个数据项。
     *
     * @param key 存储键
     * @return 数据项，不存在时返回 null
     */
    public UserDataItem get(String key) {
        List<UserDataItem> list = jdbcTemplate.query(
                "SELECT store_key, payload, update_time FROM user_data_store WHERE store_key = ?",
                (rs, rowNum) -> new UserDataItem(
                        rs.getString("store_key"),
                        rs.getString("payload"),
                        rs.getLong("update_time")),
                key);
        return list.isEmpty() ? null : list.get(0);
    }

    /**
     * 保存（新增或覆盖）单个数据项。
     *
     * @param key 存储键
     * @param req 保存请求
     * @return 保存后的数据项
     */
    public UserDataItem save(String key, UserDataSaveReq req) {
        long ts = req.getUpdatedAt() != null ? req.getUpdatedAt() : System.currentTimeMillis();
        String payload = req.getPayload() == null ? "" : req.getPayload();
        jdbcTemplate.update(
                "INSERT INTO user_data_store (store_key, payload, update_time) VALUES (?, ?, ?) "
                        + "ON CONFLICT (store_key) DO UPDATE SET payload = EXCLUDED.payload, update_time = EXCLUDED.update_time",
                key, payload, ts);
        return new UserDataItem(key, payload, ts);
    }

    /**
     * 批量保存数据项。
     *
     * @param req 批量保存请求
     * @return 实际保存条数
     */
    @Transactional(rollbackFor = Exception.class)
    public int saveBatch(UserDataBatchReq req) {
        if (req == null || req.getItems() == null || req.getItems().isEmpty()) {
            return 0;
        }
        List<Object[]> args = new ArrayList<>();
        for (UserDataItem item : req.getItems()) {
            if (item == null || !StringUtils.hasText(item.getKey())) {
                continue;
            }
            long ts = item.getUpdatedAt() != null ? item.getUpdatedAt() : System.currentTimeMillis();
            args.add(new Object[]{item.getKey(), item.getPayload() == null ? "" : item.getPayload(), ts});
        }
        if (args.isEmpty()) {
            return 0;
        }
        jdbcTemplate.batchUpdate(
                "INSERT INTO user_data_store (store_key, payload, update_time) VALUES (?, ?, ?) "
                        + "ON CONFLICT (store_key) DO UPDATE SET payload = EXCLUDED.payload, update_time = EXCLUDED.update_time",
                args);
        return args.size();
    }

    /**
     * 删除数据项。
     *
     * @param key 存储键
     */
    public void delete(String key) {
        jdbcTemplate.update("DELETE FROM user_data_store WHERE store_key = ?", key);
    }
}
